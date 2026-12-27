-- Numeric mission keys keep future archives separate from the original tables.
CREATE TABLE webcast_launches (
 flight INTEGER PRIMARY KEY,
 epoch INTEGER,
 window_end INTEGER,
 checked INTEGER NOT NULL,
 source TEXT NOT NULL,
 locked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE webcast_readings (
 flight INTEGER NOT NULL,
 met INTEGER NOT NULL,
 stream INTEGER NOT NULL,
 received INTEGER NOT NULL,
 quality INTEGER NOT NULL,
 payload TEXT NOT NULL,
 raw_lat REAL,
 raw_lon REAL,
 PRIMARY KEY (flight, met, stream)
);
CREATE INDEX webcast_recent ON webcast_readings(received DESC, flight);
CREATE TABLE webcast_forecasts (
 flight INTEGER NOT NULL,
 minute INTEGER NOT NULL,
 stream INTEGER NOT NULL,
 issued INTEGER NOT NULL,
 received INTEGER NOT NULL,
 source TEXT NOT NULL,
 forecast TEXT NOT NULL,
 PRIMARY KEY (flight, minute, stream)
);
