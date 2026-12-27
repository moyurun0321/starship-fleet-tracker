CREATE TABLE webcast_samples (
 slot INTEGER PRIMARY KEY,
 received INTEGER NOT NULL,
 met INTEGER NOT NULL,
 payload TEXT NOT NULL,
 quality INTEGER NOT NULL
);
