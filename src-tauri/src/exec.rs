//! External processes and the audit log shared by Lab and Discovery (SPEC §7).
//!
//! Only the callers decide which program and which arguments: this module runs them with a
//! timeout and no console window, and appends one JSON line per command to the workspace audit.

use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub struct Output {
    /// `None` when the timeout killed the process.
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub elapsed: Duration,
}

impl Output {
    /// stdout and stderr together, for logs and messages.
    pub fn text(&self) -> String {
        format!("{}{}", self.stdout, self.stderr)
    }

    pub fn ok(&self, what: &str) -> Result<(), String> {
        match self.code {
            Some(0) => Ok(()),
            None => Err(format!("{what}: tempo scaduto")),
            Some(c) => Err(format!("{what} (codice {c}): {}", last_lines(&self.text(), 6))),
        }
    }
}

/// Runs `program` with `args`, optional stdin and extra environment, killing it after `timeout`.
pub fn run(program: &str, args: &[String], stdin: Option<&str>, envs: &[(&str, &Path)], timeout: Duration) -> Result<Output, String> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    for (key, value) in envs {
        cmd.env(key, value);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashes from a GUI app
    }
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|e| format!("{program} non avviabile: {e}. È installato e nel PATH?"))?;
    if let (Some(input), Some(mut pipe)) = (stdin, child.stdin.take()) {
        pipe.write_all(input.as_bytes()).map_err(|e| e.to_string())?;
    }
    let reader = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut s = String::new();
            if let Some(mut p) = pipe {
                let _ = p.read_to_string(&mut s);
            }
            s
        })
    };
    let out = reader(child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let err = reader(child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let code = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status.code();
        }
        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    Ok(Output { code, stdout: out.join().unwrap_or_default(), stderr: err.join().unwrap_or_default(), elapsed: started.elapsed() })
}

/// Command line for logs and audit. The value after `--kubeconfig` is a private path: hidden.
pub fn display(program: &str, args: &[String]) -> String {
    let mut out = vec![program.to_string()];
    let mut hide = false;
    for a in args {
        if hide {
            out.push("<lab-kubeconfig>".into());
            hide = false;
            continue;
        }
        hide = a == "--kubeconfig";
        out.push(if a.contains(' ') { format!("{a:?}") } else { a.clone() });
    }
    out.join(" ")
}

/// Appends one line to `audit/<mode>-YYYY-MM.jsonl`. Failures are returned, not fatal to the caller.
pub fn audit(workspace: &Path, mode: &str, fields: Value) -> Result<(), String> {
    let (date, time) = utc_now();
    let mut line = json!({ "time": time, "mode": mode });
    if let (Some(line), Value::Object(extra)) = (line.as_object_mut(), fields) {
        line.extend(extra);
    }
    let dir = workspace.join("audit");
    let path = dir.join(format!("{mode}-{}.jsonl", &date[..7]));
    std::fs::create_dir_all(&dir)
        .and_then(|_| {
            let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path)?;
            writeln!(f, "{line}")
        })
        .map_err(|e| format!("audit non scritto: {e}"))
}

/// UTC date (`YYYY-MM-DD`) and RFC 3339 time, without a date library.
pub fn utc_now() -> (String, String) {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (secs / 86_400, secs % 86_400);
    // Civil from days (H. Hinnant).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    let date = format!("{y:04}-{m:02}-{d:02}");
    let time = format!("{date}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60);
    (date, time)
}

pub fn last_lines(text: &str, n: usize) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(n)..].join(" | ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_hides_the_kubeconfig_and_dates_are_utc() {
        let shown = display("kubectl", &["--kubeconfig".into(), "C:/Users/me/AppData/kc".into(), "get".into(), "pods".into()]);
        assert_eq!(shown, "kubectl --kubeconfig <lab-kubeconfig> get pods");
        let (date, time) = utc_now();
        assert_eq!(date.len(), 10);
        assert!(time.starts_with(&date) && time.ends_with('Z'));
    }

    #[test]
    fn audit_appends_json_lines() {
        let dir = tempfile::tempdir().unwrap();
        audit(dir.path(), "discovery", json!({ "command": "kubectl get pods" })).unwrap();
        audit(dir.path(), "discovery", json!({ "command": "kubectl version" })).unwrap();
        let file = std::fs::read_dir(dir.path().join("audit")).unwrap().next().unwrap().unwrap().path();
        let text = std::fs::read_to_string(file).unwrap();
        let lines: Vec<Value> = text.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[1]["mode"], "discovery");
        assert_eq!(lines[1]["command"], "kubectl version");
    }
}
