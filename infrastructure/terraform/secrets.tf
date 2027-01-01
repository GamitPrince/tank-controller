# Two empty safes for the database logins (S-200). The tech lead types the values in the AWS
# console (see ../README.md). Never give Terraform a value or let it read one: it would be in
# the plan and in the state.
resource "aws_secretsmanager_secret" "database" {
  for_each = {
    database-app   = "The backend's own login, tankapi_app"
    database-owner = "The owner of the tables"
  }

  name        = "tank-ai-${each.key}-${var.environment}"
  description = each.value
}
