# The network of the backend (S-200). # No AWS account and no login, the provider is
# mocked. "apply" only fills in made-up values for what AWS would answer.
mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/another" }
  }

  mock_resource "aws_cognito_user_pool" {
    defaults = {
      id  = "ap-south-1_pool1"
      arn = "arn:aws:cognito-idp:ap-south-1:123456789012:userpool/ap-south-1_pool1"
    }
  }

  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:ap-south-1:123456789012:function:trigger" }
  }

  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:loadbalancer/app/x/1" }
  }

  mock_resource "aws_ecs_cluster" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:cluster/x" }
  }

  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:ap-south-1:123456789012:task-definition/x:1" }
  }

  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-south-1:123456789012:targetgroup/x/1" }
  }

  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/x" }
  }
}

variables {
  environment    = "test"
  aws_region     = "ap-south-1"
  aws_account_id = "123456789012"

  device_ca_certificate = "-----BEGIN CERTIFICATE-----made up"
  backend_image         = "ghcr.io/gamitprince/tank-controller/backend@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  switched_on           = true
}

run "only_the_load_balancer_reaches_the_web_api_and_nobody_the_rest" {
  assert {
    condition = (
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.security_group_id == aws_security_group.backend["web-api"].id &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.referenced_security_group_id == aws_security_group.backend["load-balancer"].id &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.cidr_ipv4 == null &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.cidr_ipv6 == null &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.ip_protocol == "tcp" &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.from_port == 8000 &&
      aws_vpc_security_group_ingress_rule.web_api_from_load_balancer.to_port == 8000
    )
    error_message = "The web API accepts others than the load balancer, or not the load balancer."
  }

  # That rule is the only one. A rule can be written in three ways.
  assert {
    condition = flatten([
      for name in fileset(path.module, "*.tf") : regexall(
        "(aws_vpc_security_group_ingress_rule|aws_security_group_rule|\\bingress)\"?[ \\t]*(?:\"|=|\\{)",
        file("${path.module}/${name}")
      )
    ]) == ["aws_vpc_security_group_ingress_rule"]
    error_message = "There is another way in. Nothing may accept a connection from the internet."
  }
}

run "the_way_out" {
  assert {
    condition = { for name, rule in aws_vpc_security_group_egress_rule.way_out : name => [
      rule.security_group_id, rule.cidr_ipv4, rule.ip_protocol, rule.from_port, rule.to_port
      ] } == { for name in ["web-api", "workers"] : name => [
      aws_security_group.backend[name].id, "0.0.0.0/0", "tcp", 0, 65535
    ] }
    error_message = "A container cannot reach the image, AWS or the database, or others can."
  }

  assert {
    condition = (
      aws_vpc_security_group_egress_rule.load_balancer_to_web_api.security_group_id == aws_security_group.backend["load-balancer"].id &&
      aws_vpc_security_group_egress_rule.load_balancer_to_web_api.referenced_security_group_id == aws_security_group.backend["web-api"].id &&
      aws_vpc_security_group_egress_rule.load_balancer_to_web_api.cidr_ipv4 == null &&
      aws_vpc_security_group_egress_rule.load_balancer_to_web_api.from_port == 8000 &&
      aws_vpc_security_group_egress_rule.load_balancer_to_web_api.to_port == 8000
    )
    error_message = "The load balancer reaches more or less than the web API."
  }

  # Only the containers' subnets lead to the internet, without a NAT gateway.
  assert {
    condition = (
      toset([for link in aws_route_table_association.containers : "${link.subnet_id} ${link.route_table_id}"]) ==
      toset([for subnet in aws_subnet.containers : "${subnet.id} ${aws_route_table.containers.id}"]) &&
      aws_route.way_out.route_table_id == aws_route_table.containers.id &&
      aws_route.way_out.destination_cidr_block == "0.0.0.0/0" &&
      aws_route.way_out.gateway_id == aws_internet_gateway.backend.id &&
      length(flatten([for name in fileset(path.module, "*.tf") : regexall(
        "resource \"(?:aws_route|aws_route_table_association|aws_main_route_table_association|aws_default_route_table|aws_nat_gateway)\"",
        file("${path.module}/${name}")
      )])) == 2
    )
    error_message = "The load balancer's subnets lead to the internet, or the containers' do not."
  }

  assert {
    condition     = alltrue([for subnet in aws_subnet.containers : !subnet.map_public_ip_on_launch])
    error_message = "Everything in these subnets gets a public address, also what does not ask for one."
  }

  assert {
    condition = (
      aws_vpc_endpoint.s3.service_name == "com.amazonaws.ap-south-1.s3" &&
      aws_vpc_endpoint.s3.vpc_endpoint_type == "Gateway" &&
      aws_vpc_endpoint.s3.route_table_ids == toset([aws_route_table.containers.id]) &&
      aws_vpc.backend.enable_dns_support && aws_vpc.backend.enable_dns_hostnames
    )
    error_message = "The way to the buckets leaves AWS."
  }
}

run "the_load_balancer_is_private_and_checks_the_web_api" {
  assert {
    condition = [for balancer in aws_lb.web_api : [
      balancer.internal, balancer.load_balancer_type, balancer.security_groups, balancer.subnets
      ]] == [[
      true, "application", toset([aws_security_group.backend["load-balancer"].id]),
      toset([for subnet in aws_subnet.load_balancer : subnet.id])
    ]]
    error_message = "The load balancer has a public address, another group or other subnets."
  }

  assert {
    condition = (
      [for listener in aws_lb_listener.web_api : [
        listener.load_balancer_arn, listener.port, listener.protocol, one(listener.default_action).target_group_arn
      ]] == [[aws_lb.web_api[0].arn, 80, "HTTP", aws_lb_target_group.web_api.arn]] &&
      aws_lb_target_group.web_api.target_type == "ip" &&
      aws_lb_target_group.web_api.port == 8000 &&
      one(aws_lb_target_group.web_api.health_check).path == "/health" &&
      one(aws_lb_target_group.web_api.health_check).matcher == "200"
    )
    error_message = "The load balancer does not lead to the web API, or does not check it."
  }

  assert {
    condition = (
      strcontains(file("${path.module}/../../backend/Dockerfile"), "\"--port\", \"8000\"") &&
      strcontains(file("${path.module}/../../backend/tankapi/main.py"), "@app.get(\"/health\")")
    )
    error_message = "The web API listens on another port or has no /health."
  }
}

run "the_addresses_in_test" {
  assert {
    condition = [
      aws_vpc.backend.cidr_block,
      [for zone, subnet in aws_subnet.load_balancer : "${subnet.availability_zone} ${subnet.cidr_block}"],
      [for zone, subnet in aws_subnet.containers : "${subnet.availability_zone} ${subnet.cidr_block}"],
      ] == [
      "10.20.0.0/16",
      ["ap-south-1a 10.20.0.0/24", "ap-south-1b 10.20.1.0/24"],
      ["ap-south-1a 10.20.10.0/24", "ap-south-1b 10.20.11.0/24"],
    ]
    error_message = "The network differs from S-200."
  }
}

run "the_addresses_in_live_are_others" {
  command = plan

  variables {
    environment = "prod"
  }

  assert {
    condition     = aws_vpc.backend.cidr_block == "10.30.0.0/16" && aws_subnet.containers["ap-south-1b"].cidr_block == "10.30.11.0/24"
    error_message = "Test and live share addresses, so one database network cannot be connected to both."
  }
}
