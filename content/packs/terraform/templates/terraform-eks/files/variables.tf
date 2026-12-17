variable "region" {
  description = "Regione AWS"
  type        = string
  default     = "eu-south-1"
}

variable "cluster_name" {
  description = "Nome del cluster e della VPC"
  type        = string
  default     = "__NAME__"
}

variable "kubernetes_version" {
  description = "Versione Kubernetes supportata da EKS"
  type        = string
  default     = "1.33"
}

variable "vpc_cidr" {
  type    = string
  default = "10.0.0.0/16"
}

variable "single_nat_gateway" {
  description = "Un solo NAT gateway: costi minori, nessuna ridondanza tra AZ"
  type        = bool
  default     = false
}

variable "admin_cidrs" {
  description = "CIDR autorizzati a raggiungere l'API server"
  type        = list(string)
}

variable "node_instance_types" {
  type    = list(string)
  default = ["m6i.large"]
}
