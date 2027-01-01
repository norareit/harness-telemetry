# Shared memory of Postgres

## Context

Postgres keeps what the parallel workers of a query share in `/dev/shm` of its container. Docker gives a container 64 MB
there unless the stack or the configuration of the Docker daemon says otherwise, and the server stack does not.

Unit 0027 let the site set `shared_buffers` and `work_mem`. Its record names the 64 MB as a concern, and its check
against a copy of the server's database, with the example's settings and 64 MB, saw no parallel query fail.

### Observed behavior

On 2027-01-01 the panel Units of the dashboard `harness-units` showed no data but this error:

```text
db query error: pq: could not resize shared memory segment "/PostgreSQL.1943184012" to 8388608 bytes: No space left on
device
```

### Expected behavior

The panels of the dashboards show their data, also when they run together and with the memory settings of the example.

### Steps to reproduce

The error was seen once and has not been reproduced. It is expected under these conditions:

1. Run the server stack without a size for `/dev/shm`, with the example's `work_mem` of 16 MB and an amount of data for
   which Postgres plans parallel hashes.
2. Open the dashboard `harness-units`, whose panels run their queries together, and reload it until the queries that
   overlap need more than 64 MB of shared memory.

### Root cause

Inferred from the error and the configuration of the stack, and not measured on the server.

* The segment the error names is one of Postgres's dynamic shared memory, which on Linux lies in `/dev/shm`. Its "no
  space left" is about that file system, and not about the disk.
* `docker-compose.yml` sets no size for it, so the default of the Docker daemon holds, which is 64 MB unless the daemon
  is configured otherwise.
* A parallel hash may use the memory of all its processes together, in shared memory: with the example's `work_mem`, 32
  MB for each process, so 96 MB with two workers and the leader. One query can therefore pass 64 MB, and queries that
  run together share the same 64 MB.

`df -h /dev/shm` in the container of Postgres, which the human can run before the approval, shows whether the size is 64
MB.

### Fix

The server stack gives the container of Postgres a larger `/dev/shm`, which the site can set.

## Requirements

1. Without a setting of the site, the container of Postgres has a `/dev/shm` of 512 MB. An empty setting counts as none.
2. The site's configuration can set another size, as `POSTGRES_SHM_SIZE`, and the container then has that size.
3. The example of the site's configuration holds the setting with the value `512mb`, beside the two memory settings.
4. The README describes the setting with the other memory settings: what it does, its default, that it is a ceiling and
   not memory taken in advance, that what is used counts as memory of the server, that a higher `work_mem` or more
   queries at once need more of it, and the error that shows when it is too small. What the README says there of a site
   that sets neither of the two other settings stays true.
5. A regression test in the suite of the agent fails on the stack as it is now, and holds the default, the empty setting
   and a size that the site sets.

## Decisions

* **The supported usage** is the server stack of this repository, run with Docker Compose on a server of 4 GB or more,
  with the example's memory settings or lower ones and the dashboards of this repository. A site with a higher
  `work_mem` chooses its own size.
* **There is a default, unlike for the settings of unit 0027.** Those stay absent when the site sets none, since
  Postgres's own defaults work. Here the default is Docker's, which is not chosen for Postgres, and a site that updates
  the stack without editing its `.env` would keep the error.
* **The default is 512 MB.** It holds five parallel hashes of 96 MB at once. It is a ceiling, so a server that needs
  less pays nothing. Rejected: 128 or 256 MB, which hold only one or two such hashes, too few for panels that run
  together, and 1 GB or more, a large share of a server of 4 GB that runs other services too. The size is reasoned and
  not measured: queries that together need more still fail with the same error, and the site then raises it.
* **Rejected: a lower `work_mem`.** It makes the error rarer, and slows the queries that unit 0027 made faster.
* **Rejected: no parallel workers.** It avoids this memory, and gives up the speed of every query that Postgres plans
  with parallel workers.
* **Rejected: the shared memory of the host, by `ipc: host`.** It has no fixed ceiling of its own and gives up the
  isolation of the container.

## Non-goals

* Changing a query, a dashboard or the other memory settings
* Applying the change to the live server, which is the human's step after the review: copying the compose file and
  running `docker compose up -d`, which makes the container again and restarts Postgres

## Beyond the request

None
