-- One validated full fit and one short coast per anonymous contribution lane.
-- A NULL payload marks an invalidated fit so late packets cannot restore it.
CREATE TABLE webcast_orbits (
 lane INTEGER NOT NULL,
 kind INTEGER NOT NULL,
 met INTEGER NOT NULL,
 received INTEGER NOT NULL,
 payload TEXT,
 PRIMARY KEY (lane, kind)
);
