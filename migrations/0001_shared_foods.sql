CREATE TABLE catalogue_foods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE,
    unit TEXT NOT NULL CHECK (unit IN ('g', 'mL')),
    kcal REAL NOT NULL CHECK (kcal >= 0),
    protein REAL,
    carbs REAL,
    fat REAL,
    source TEXT,
    UNIQUE (name, unit)
);
