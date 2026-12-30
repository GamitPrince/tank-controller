# Measuring the database (S-179, S-187)

`tiger_measure.py` stores simulator batches through the backend's own ingest code, then reports sizes and query times. It works only on a database that is migrated and holds nothing but its own `BENCH-` devices; anything else is refused. **Never point it at a database that matters.** The results are in `docs/stories/S-179-tiger-cloud.md` and, for the tables since S-186, `docs/stories/S-187-measure-again.md`.

Run it from `backend/`. The simulator must be installed in the same environment (`pip install -e ../simulator`).

```bash
export TANKAPI_DATABASE_URL="postgresql+psycopg:///?service=<name>"
export PGSSLROOTCERT="$(python -c 'import certifi; print(certifi.where())')"  # on Windows
python -m alembic upgrade head
python -m tanksim --scans 3600 --boot-unix-s $(( $(date +%s) - 3660 )) --batches hour.txt
python -m bench.tiger_measure load hour.txt --devices A     # one device-hour through ingest
python -m bench.tiger_measure fill A --hours 23 --noise 20  # up to one day, copied back in time
python -m bench.tiger_measure sizes
python -m bench.tiger_measure one-table                     # the smaller table that S-179 measured
python -m bench.tiger_measure compress                      # changes this database for good
python -m bench.tiger_measure queries A
python -m bench.tiger_measure fill A --hours 144 --scans-only  # more history, scans alone
python -m bench.tiger_measure fill A --hours 2279 --noise 20 --pack  # 95 days with all readings
```

`fill --pack` compresses after each day, so 95 days need about 4 GB. It takes 1 to 1.5 hours.

- One Python process stores a limited number of messages a second, whatever its connections. For the insert rate, start several at the same time with different `--devices`.
- Since migration 0016 (S-185) the database compresses by itself, every 15 minutes. To measure uncompressed rows, pause those two policies first (`alter_job(job_id, scheduled => false)`). `compress` compresses everything at once.
- A run by hand (`CALL run_job(...)`) of the refresh policy does not count as its last success, by which `tankapi.trim` counts back. Only the scheduler's own run does.
- PostgreSQL grows files in steps, so the compressed size of one device-day is an upper figure.
- `service=` names an entry in the PostgreSQL service file, and the password is in `pgpass.conf`. No host name or password belongs on the command line.
