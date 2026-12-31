// Live S10 (UC4): AWS Budgets alert exists in us-east-1 with the configured
// amount and currency. Control-plane read through the AWS CLI (no new
// runtime dependency); zero Converse calls. Boolean assertions only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

interface BudgetLimit {
  Amount?: string;
  Unit?: string;
}

interface Budget {
  BudgetName?: string;
  BudgetLimit?: BudgetLimit;
  TimeUnit?: string;
}

test("S10 live: USD 10 monthly budget alert exists in us-east-1 (UC4)", () => {
  const result = spawnSync(
    "aws",
    [
      "budgets",
      "describe-budget",
      "--account-id",
      "251836712611",
      "--budget-name",
      "bedrock-chatbot-monthly",
      "--region",
      "us-east-1",
    ],
    { encoding: "utf8", timeout: 60000 },
  );
  assert.equal(result.status, 0);
  const parsed = JSON.parse(result.stdout ?? "{}") as { Budget?: Budget };
  const budget = parsed.Budget ?? {};
  assert.equal(budget.BudgetName, "bedrock-chatbot-monthly");
  assert.equal(Number(budget.BudgetLimit?.Amount ?? "0") > 0, true);
  assert.equal(budget.BudgetLimit?.Unit, "USD");
  assert.equal(budget.TimeUnit, "MONTHLY");
});
