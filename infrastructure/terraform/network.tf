# Our own network for the backend (S-200). Nothing in here accepts a connection from the
# internet: the web API is reached through the private load balancer only, all other parts by
# nobody. The containers need public addresses for the way out, which saves a NAT gateway.

locals {
  # Different in test and live, so that one database network can be connected to both later
  network = var.environment == "prod" ? "10.30.0.0/16" : "10.20.0.0/16"
  zones   = { "${var.aws_region}a" = 0, "${var.aws_region}b" = 1 }

  web_api_port = 8000 # as in backend/Dockerfile
}

resource "aws_vpc" "backend" {
  cidr_block = local.network

  # The endpoint for S3 needs both
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = "tank-ai-${var.environment}"
  }
}

# AWS gives every network a group that lets its members talk to each other. It stays empty.
resource "aws_default_security_group" "unused" {
  vpc_id = aws_vpc.backend.id
}

# The load balancer's subnets have no way to or from the internet.
resource "aws_subnet" "load_balancer" {
  for_each = local.zones

  vpc_id            = aws_vpc.backend.id
  availability_zone = each.key
  cidr_block        = cidrsubnet(local.network, 8, each.value)

  tags = {
    Name = "tank-ai-load-balancer-${each.key}-${var.environment}"
  }
}

# The containers' subnets lead to the internet. An address there is public only when a service
# or a job asks for it.
resource "aws_subnet" "containers" {
  for_each = local.zones

  vpc_id                  = aws_vpc.backend.id
  availability_zone       = each.key
  cidr_block              = cidrsubnet(local.network, 8, 10 + each.value)
  map_public_ip_on_launch = false

  tags = {
    Name = "tank-ai-containers-${each.key}-${var.environment}"
  }
}

resource "aws_internet_gateway" "backend" {
  vpc_id = aws_vpc.backend.id
}

resource "aws_route_table" "containers" {
  vpc_id = aws_vpc.backend.id
}

resource "aws_route" "way_out" {
  route_table_id         = aws_route_table.containers.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.backend.id
}

resource "aws_route_table_association" "containers" {
  for_each = local.zones

  subnet_id      = aws_subnet.containers[each.key].id
  route_table_id = aws_route_table.containers.id
}

# The way to the two buckets stays inside AWS, and is free
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.backend.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.containers.id]
}

# Who may reach what. A group without a rule lets nothing in and nothing out; "workers" is
# for the consumer, the audit copy, the trim and the database step.
resource "aws_security_group" "backend" {
  for_each = {
    load-balancer = "The private load balancer of the web API"
    web-api       = "The web API"
    workers       = "The parts that nobody connects to"
  }

  name        = "tank-ai-${each.key}-${var.environment}"
  description = each.value
  vpc_id      = aws_vpc.backend.id
}

resource "aws_vpc_security_group_egress_rule" "load_balancer_to_web_api" {
  security_group_id            = aws_security_group.backend["load-balancer"].id
  referenced_security_group_id = aws_security_group.backend["web-api"].id
  ip_protocol                  = "tcp"
  from_port                    = local.web_api_port
  to_port                      = local.web_api_port
}

# The only way in
resource "aws_vpc_security_group_ingress_rule" "web_api_from_load_balancer" {
  security_group_id            = aws_security_group.backend["web-api"].id
  referenced_security_group_id = aws_security_group.backend["load-balancer"].id
  ip_protocol                  = "tcp"
  from_port                    = local.web_api_port
  to_port                      = local.web_api_port
}

# The image, AWS's services and the database. Every port, because the database's own is known
# only to its safe.
resource "aws_vpc_security_group_egress_rule" "way_out" {
  for_each = toset(["web-api", "workers"])

  security_group_id = aws_security_group.backend[each.key].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 0
  to_port           = 65535
}

# The load balancer and its listener are all that costs by the hour here, so the switch
# removes them. Nothing but the services may depend on them.
resource "aws_lb" "web_api" {
  count = var.switched_on ? 1 : 0

  name                       = "tank-ai-web-api-${var.environment}"
  internal                   = true
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.backend["load-balancer"].id]
  subnets                    = [for subnet in aws_subnet.load_balancer : subnet.id]
  drop_invalid_header_fields = true
}

# Unencrypted inside our own network only (S-196, decision 6)
resource "aws_lb_listener" "web_api" {
  count = var.switched_on ? 1 : 0

  load_balancer_arn = aws_lb.web_api[0].arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web_api.arn
  }
}

resource "aws_lb_target_group" "web_api" {
  name        = "tank-ai-web-api-${var.environment}"
  vpc_id      = aws_vpc.backend.id
  target_type = "ip" # what Fargate needs
  port        = local.web_api_port
  protocol    = "HTTP"

  # Time (seconds) for an old container's last answers before AWS stops it. It holds its
  # database connections that long.
  deregistration_delay = 30

  health_check {
    path    = "/health"
    matcher = "200"
  }
}
