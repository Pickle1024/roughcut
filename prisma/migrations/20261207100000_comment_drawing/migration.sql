-- Video comments can carry one annotation drawing: strokes with percent coordinates (PLAN.md decision 18).

ALTER TABLE "Comment" ADD COLUMN "drawing" JSONB;
