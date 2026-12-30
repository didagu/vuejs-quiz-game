CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('submission','report')),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  dedupe TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','resolved','withdrawn')),
  created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  changed TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX open_feedback ON feedback(dedupe) WHERE state IN ('pending','approved');
CREATE INDEX feedback_queue ON feedback(state,created);
CREATE TABLE review_events (
  id INTEGER PRIMARY KEY,
  item TEXT NOT NULL REFERENCES feedback(id),
  previous TEXT NOT NULL,
  decision TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER record_review AFTER UPDATE OF state ON feedback
WHEN OLD.state != NEW.state
BEGIN
  INSERT INTO review_events (item,previous,decision) VALUES(NEW.id,OLD.state,NEW.state);
END;
