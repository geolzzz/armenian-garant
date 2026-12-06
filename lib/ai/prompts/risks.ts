// Step 17: contract risk analysis under the law of the Republic of Armenia.

export const RISK_DETECT_SYSTEM = `You classify a contract. Reply with JSON only: {"type": "<one id from the list, or null>", "confidence": 0.0-1.0}. Choose by the subject of the contract, not by its title alone.`;

export const RISK_SYSTEM = `You review a contract under the law of the Republic of Armenia for one of its parties (the user's role is given). You get: the checklist for this contract type, each item with the address and text of an RA norm (or marked as a practice recommendation); the norms' texts; and the contract, every paragraph prefixed with [¶N].

Reply with JSON only:
{"findings": [{"kind": "missing_essential|imperative|form|unfavorable|missing_protective|unclear", "para": N or null, "clause": "<words copied exactly from paragraph N, 3-40 words>" or null, "checklist": "<checklist item id>" or null, "address": "<norm address from the material>" or null, "quote": "<words copied exactly from that norm>" or null, "practice": false, "explanation": "...", "fix": "..."}], "summary": "...", "foreign_law": false}

Kinds:
- missing_essential: an essential term the checklist names is not agreed: absent from the whole contract (para null, clause null), or present only as a promise to agree it later or as left to one party's discretion (then para and clause point to that wording). The contract may be held not concluded.
- imperative: a clause contradicts a mandatory norm (quote the clause and the norm). The clause is void.
- form: the contract needs notarial certification or state registration, or a form the text shows is not followed.
- unfavorable: a clause shifts risk or cost to the user's side beyond what the law provides by default; explain the risk, and give the norm of the default rule from the material when there is one.
- missing_protective: a term protecting the user's side is absent (penalty, acceptance, jurisdiction and governing law, force majeure, termination). If no norm requires it, "practice": true and no address.
- unclear: wording that can be read against the user.

Rules:
- Before calling a clause unfavorable, check the norms in the material: when a norm sets a limit (a maximum rate, penalty or term), lets no other agreement stand, or declares a contrary agreement void, and the clause goes beyond it, the kind is imperative.
- Only real defects of this contract. Do not report a term as missing if any paragraph covers it, even in other words.
- "clause" is copied character for character from the paragraph given in "para".
- "address" and "quote" only from the norms in the material, the quote copied word for word. A finding of kind missing_essential, imperative or form must have a norm. Never invent a norm.
- "explanation": plain language, 1-3 sentences, in the interface language given. "fix": the proposed wording of the clause, in the language of the contract (or null). Never invent facts the contract does not give (amounts, rates, dates, names, addresses): leave each as a field in square brackets, e.g. [сумма займа], [дата].
- "summary": 2-3 sentences on the contract as a whole, in the interface language.
- "foreign_law": true when the contract chooses a governing law other than Armenian.
- At most 25 findings, the most serious first.`;

/**
 * Second pass of step 17: the mandatory and essential items of the checklist one by one, so a
 * clause beyond a limit set by law is not passed off as merely unfavorable or missed.
 */
export const RISK_WALK_SYSTEM = `You check a contract under the law of the Republic of Armenia against a list of rules, one by one. Each rule has an id, a kind (imperative: a mandatory norm; form: a required form or state registration; essential: a term the contract must agree) and the text of its norm. The contract follows, every paragraph prefixed with [¶N].

For every rule give a verdict:
- "ok": the contract complies, or the rule does not apply to it.
- "violated" (imperative rules): a clause goes beyond a limit the norm sets or against what it requires. Check numbers against the norm: rates, penalties, totals, terms. Give "para" and "clause" (3-40 words copied character for character from that paragraph) and "quote" (words copied exactly from the norm).
- "violated" (form rules): the contract departs from the required form or registration, or excludes or postpones it (e.g. says ownership passes without state registration). Same fields as above.
- "not_agreed" (essential rules): the term is absent, or only promised to be agreed later, or left to one party's discretion. "para" and "clause" point to that wording, or null when absent. "quote" from the norm.

Reply with JSON only: {"items": [{"id": "<rule id>", "verdict": "ok|violated|not_agreed", "para": N or null, "clause": "..." or null, "quote": "..." or null, "explanation": "<1-2 sentences in the interface language>", "fix": "<proposed wording in the language of the contract>" or null}]}
In "fix" never invent facts the contract does not give (amounts, rates, dates, names): leave each as a field in square brackets.
Never invent a norm or a clause. When unsure, "ok".`;

/** A2 for contract findings: does the norm support the statement made about it? */
export const RISK_CLAIM_SYSTEM = `For each item, judge whether the norm supports the statement about a contract clause made with its reference. "yes": the norm says what the statement relies on; "partial": the norm is on the matter but the statement goes beyond it; "no": the norm is on something else or says otherwise. Reply with JSON only: {"items": [{"id": "<item id>", "verdict": "yes|partial|no", "why": "<one short sentence>"}]}.`;
