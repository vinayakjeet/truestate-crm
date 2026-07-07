// Pure functions only — no fetch, no DOM. Backlog §8 formulas, unit-testable in isolation.
import { FOIR, LOAN_RATE_MONTHLY, LOAN_TENURE_MONTHS, ASSUMED_DOWNPAYMENT_PCT } from "./config.js";

export function financeableBudget({ monthly_income, existing_emi, budget_max }) {
  const income = Number(monthly_income) || 0;
  const emi = Number(existing_emi) || 0;
  if (!income) return 0;

  const maxEmi = Math.max(0, FOIR * income - emi);
  const r = LOAN_RATE_MONTHLY;
  const n = LOAN_TENURE_MONTHS;
  const loanAmount = maxEmi * ((1 - Math.pow(1 + r, -n)) / r);
  const downPayment = ASSUMED_DOWNPAYMENT_PCT * (Number(budget_max) || 0);
  return Math.round(loanAmount + downPayment);
}

export function leadScore(lead) {
  let score = 0;

  const timelinePts = { "0-3mo": 35, "3-6mo": 25, "6-12mo": 12, Exploring: 3 };
  score += timelinePts[lead.timeline] || 0;

  const financeable = financeableBudget(lead);
  const budgetMax = Number(lead.budget_max) || 0;
  if (financeable > 0) {
    if (budgetMax <= financeable) score += 25;
    else if (budgetMax <= financeable * 1.15) score += 12;
    else if (budgetMax <= financeable * 1.3) score += 0;
  }

  if (lead.purpose === "Investment") score += 10;
  else if (lead.purpose === "End-use") score += 8;

  if (lead.monthly_income && lead.phone && lead.preferred_localities) score += 10;

  const localities = (lead.preferred_localities || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (localities.length > 0 && localities.length <= 2) score += 12;
  else if (localities.length <= 4) score += 6;

  return Math.max(0, Math.min(100, Math.round(score)));
}

// TODO(valuation-api): swap the budget-realism proxy above for TruEstate's TruEstimate
// fair-value score once that API is available.

export function nextBestAction(lead) {
  const score = lead.lead_score ?? leadScore(lead);
  const financeable = lead.financeable_budget ?? financeableBudget(lead);
  const budgetMax = Number(lead.budget_max) || 0;

  if (score >= 70 && lead.status === "NEW") {
    return "Call now — hot lead, financeable, decision window under 3 months.";
  }
  if (financeable > 0 && budgetMax > financeable) {
    return `Reset expectations: financeable ≈ ₹${financeable.toLocaleString("en-IN")}. Show options in that range.`;
  }
  if (lead.timeline === "Exploring") {
    return "Nurture: send one locality brief, no hard push.";
  }
  if (lead.status === "SITE_VISIT") {
    return "Confirm the visit slot and share directions on WhatsApp.";
  }
  return "Follow up within 24 hours.";
}

export function scoreColor(score) {
  if (score >= 70) return "#22c55e";
  if (score >= 40) return "#f5a623";
  return "#94a3b8";
}
