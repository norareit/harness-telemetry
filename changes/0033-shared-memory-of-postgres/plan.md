# Shared memory of Postgres

## Approach

The service `postgres` of the server stack gets one key, `shm_size: ${POSTGRES_SHM_SIZE:-512mb}`. Compose uses the
default of `:-` both for a variable that is not set and for an empty one, which is what R1 asks. The size goes to the
container and not to Postgres, so the `command` stays as it is.

The regression test follows the existing ones in `agent/test/server-stack.test.js`: it takes the value from the compose
file as text and expands it with `sh`, whose `${NAME:-...}` is that of Compose. It needs neither Docker nor a YAML
parser, which the suite does not have. What a container really gets is a check by hand, under "Verification".

The two existing settings have no default of the tool and the new one has. The texts of `.env.example` and the README
that say "both", "neither" or "without them" are about the two, and have to stay true beside the third.

## Files

- `agent/test/server-stack.test.js`: the regression test, and the new setting in the example
- `server/docker-compose.yml`: `shm_size` of the service `postgres`
- `server/.env.example`: `POSTGRES_SHM_SIZE`
- `README.md`: the section "Memory settings of Postgres"

## Tasks

- [x] In `server-stack.test.js`, move the match that finds the text of the service `postgres` out of `postgresCommand`
  into a function of its own, which both `postgresCommand` and the next task use. The existing tests still pass (R5)
- [x] Add a test that reads the `shm_size` of that service, fails with a message of its own when there is none, and
  expands it with `sh` as `argumentsWith` does, sharing the call of `sh` with it. It expects `512mb` without the
  variable, `512mb` with `POSTGRES_SHM_SIZE` empty, and `1gb` with `POSTGRES_SHM_SIZE=1gb` (R1, R2, R5)
- [x] Add a test that `.env.example` holds the line `POSTGRES_SHM_SIZE=512mb`, and leave the test of the two other
  settings as it is. Name this unit beside unit 0027 in the comment at the top of the file (R3, R5)
- [x] Run the file and see that the two new tests fail, each for the missing setting, and the three existing ones
  pass (R5)
- [x] Add `shm_size: ${POSTGRES_SHM_SIZE:-512mb}` to the service `postgres` in `docker-compose.yml`, after `command`,
  with a comment that says why: parallel workers share memory in `/dev/shm`, and Docker's 64 MB is too small for the
  panels of a dashboard that run together. Make the comment above `command` name the two settings it is about, since
  it says that the memory settings have no default of the stack (R1, R2)
- [x] Add `POSTGRES_SHM_SIZE=512mb` to `.env.example`, directly after `POSTGRES_WORK_MEM`, with a comment of its own
  between the two that says that it is the size of `/dev/shm` of the container and that without it the stack uses 512
  MB. Make the "Without them" of the existing comment name the two settings it is about (R3)
- [x] In the README's "Memory settings of Postgres", add the row `POSTGRES_SHM_SIZE`, `512mb`, to the table, and word
  the introduction so that what it says now stays said of `POSTGRES_SHARED_BUFFERS` and `POSTGRES_WORK_MEM` alone: that
  a site that sets neither runs with Postgres's own defaults, and that their values are an example and not a default of
  the tool (R4)
- [x] After the paragraph on choosing values, add one on `POSTGRES_SHM_SIZE` that says each of these (R4):
    - It is the size of `/dev/shm` of the container, where the parallel workers of a query share memory, as for a
      parallel hash
    - Its default is 512 MB, also when it is empty, where Docker's own is 64 MB
    - It is a ceiling and not memory taken in advance, and what is used of it counts as memory of the server
    - A higher `work_mem` or more queries at once need more of it
    - When it is too small, a panel shows `could not resize shared memory segment ... No space left on device`, which is
      about this memory and not about the disk
- [x] Leave the section's last paragraph, on `docker compose up -d`, as it is: it holds for the new setting too (R4)

## Verification

- [ ] `npm test` in `agent/` passes on the final tree
- [ ] `npm run check-changes` passes, and `npx rumdl check` reports nothing on the Markdown files of the unit's commits
- [ ] The README section, read as a whole, holds every statement R4 names and has lost none it had before
- [ ] With Docker, against a throwaway copy of `server/` under another project name and never the live stack:
  `docker compose config` shows a `shm_size` of 536870912 without the variable and with an empty one, and 1073741824
  with `1gb`, and `docker compose run --rm --no-deps postgres df -h /dev/shm` shows 512 MB without the variable. Where
  Docker is not available, as in the sandbox, log in `record.md` that this check was not made and leave it to the human

## Commit Points

- [x] The tests, of which only the two new ones fail
- [x] The compose file, `.env.example` and the README, with which all tests pass
