-- Selected text comments store the exact range: element paths + textContent offsets,
-- so the highlight can be rebuilt deterministically (PLAN.md decision 26).

ALTER TABLE "Comment" ADD COLUMN "anchorRange" JSONB;
