---
name: db-schema
description: Show a database schema as an ER diagram.
---

## 1. Extract the schema

Find the DB connection details in the repo. If the database is not reachable, start it using the repo's command. Wait until it accepts connections.

Then extract:

```bash
mermerd -c "<DSN>" --useAllTables --outputMode stdout
```

For SQLite use a relative DSN path, e.g. `sqlite3://db.db`

Stop the database as soon as the schema is obtained, including when extraction
fails, using the repo's stop command.

## 2. Draw in chat

Draw an ASCII/Unicode ER diagram in a fenced `text` block. Show each table as a box with its columns and every marker/constraint the schema has: `PK`, `FK`, `UK`, `ON UPDATE`, etc. Omit the `NOT NULL` marker. Connect related tables with arrows and cardinality labels.

```text
┌───────────────────────┐        ┌───────────────────────────────┐
│ users                 │        │ orders                        │
├───────────────────────┤        ├───────────────────────────────┤
│ id          PK        │◀───────│ user_id     FK                │
│ email       UK        │  N:1   │             ON DELETE CASCADE │
│ created_at            │        │ id          PK                │
└───────────────────────┘        └───────────────────────────────┘
```
