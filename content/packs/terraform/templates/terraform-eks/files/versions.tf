terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # Lo state resta nel bucket: mai copiarlo nel workspace o in Git.
  backend "s3" {
    bucket       = "<state-bucket>"
    key          = "__NAME__/terraform.tfstate"
    region       = "eu-south-1"
    use_lockfile = true
    encrypt      = true
  }
}
