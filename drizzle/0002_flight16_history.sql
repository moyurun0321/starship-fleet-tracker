CREATE TABLE f16_readings (
 met INTEGER NOT NULL,
 stream INTEGER NOT NULL,
 received INTEGER NOT NULL,
 quality INTEGER NOT NULL,
 payload TEXT NOT NULL,
 raw_lat REAL,
 raw_lon REAL,
 PRIMARY KEY(met,stream)
);
CREATE TABLE f16_forecasts (
 minute INTEGER NOT NULL,
 stream INTEGER NOT NULL,
 issued INTEGER NOT NULL,
 received INTEGER NOT NULL,
 source TEXT NOT NULL,
 forecast TEXT NOT NULL,
 PRIMARY KEY(minute,stream)
);
CREATE TABLE f16_imports (id INTEGER PRIMARY KEY, completed INTEGER NOT NULL);
