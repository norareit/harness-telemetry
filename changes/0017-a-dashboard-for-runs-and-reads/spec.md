# 0017 A dashboard for runs and reads

## Context

Unit 0012 added four panels to the existing `harness-usage` dashboard: the median input tokens of a run's first call,
the median tokens and the median cost of a whole run, each per week, and the files read most. Their purpose is to
follow each harness over time across the releases of AgentRite, so that a release that makes runs take in more
shows as a step in that harness's figures.

Once deployed, the panels proved hard to read:

- Each panel draws one line per harness and role, a dozen lines in similar colours, and the legend shows three of
  them, so a line cannot be told from the others without hovering
- Nothing on the charts marks when AgentRite released a version, so a step cannot be tied to a release
- A week in which a harness and role had one or two runs is drawn like a week with fifty, so noise looks like a step
- The table lists the same kit file once per project, with the full project path taking half its width

The human expected the figures on a dashboard of their own and not at the bottom of the usage dashboard, which the
wording of 0012 left open.

## Requirements

1. The four panels of 0012, with the chart of requirement 5, are on a dashboard of their own, provisioned from a file of
   their own in the same
   directory as the `harness-usage` dashboard, and the `harness-usage` dashboard no longer holds them. Every other
   panel of `harness-usage` stays as it is.
2. The new dashboard has a selector of the combination of harness and model, which offers the combinations that
   occur among the runs, and a selector of the project, which offers the projects that occur among the runs and the
   reads. A project is the last segment of the stored project path, `(unknown)` where none is stored, as on the
   `harness-usage` dashboard. Every panel of the dashboard shows only what the selected combination and projects
   hold.
3. With a combination selected, each of the three charts draws one line per role, and its legend lists every line
   with its name.
4. The model of a run is the model of its first call, the same call whose input tokens the first chart shows.
5. A fourth chart, below the three, draws the number of runs per week, with one line per role named as in the
   three charts, so that the number of runs behind every point of the three can be read from it. A week in which a
   role has fewer than 3 runs is not drawn as a point of that role in the three charts, and their descriptions state
   that minimum.
6. The three charts mark each release of AgentRite with a vertical line at the date it was published to npm,
   labelled with its version. The list holds every release of `agentrite` published to npm up to the one this
   project uses.
7. The table of files read lists each path once, with the reads and estimated tokens summed over the selected
   projects, the number of those projects, as requirement 2 defines a project, that read it and the tokens per read. It
   does not show the project path.
8. The project's `AGENTS.md` states that a change that moves this project to a newer release of `agentrite` adds
   every release since the last one listed, each with its version and its npm publication date, to the list of
   requirement 6.
9. The README names the new dashboard and what it shows, where it describes the provisioned dashboards.

## Decisions

- **Usage.** The human, as the maintainer of AgentRite, opens the dashboard in Grafana on the server to see how a
  release changed the context of each harness's runs. The figures follow one harness over time and do not compare
  harnesses, as 0012 states. The requirements hold for the data 0012 records; a run without a role is shown under
  `(no role)` as before.
- **A dashboard of its own.** It keeps the usage dashboard about spend and gives the run figures room for their own
  selectors. The alternative, a collapsed row in `harness-usage`, would share that dashboard's selectors, which
  filter by harness and model apart and not by their combination.
- **One combination at a time.** The combination selector takes a single value, which is what makes requirement 3
  hold: with one combination, the lines are the roles of that harness. A selector of several combinations would
  draw a line per combination and role again. Comparing two models of one harness is done by switching between them.
- **The model is the model of the first call.** A run can switch model, as a session of Claude Code can with
  `/model`, and a choice is needed to file it under one combination. The first call is the one the first chart
  measures, so a run's line and its first-call figure always agree. Filing a run under every model it used was
  rejected: its tokens and cost would be counted once per model.
- **Releases are dates in the dashboard file, not data the agent records.** A list of versions and dates written
  into the dashboard's annotation query is one line per release, reviewed like any other change and deployed with
  the dashboard. Recording the version each run had installed was rejected for now: it needs a new source, a
  column, a migration and a backfill, for a precision the marker does not need yet. The limitation that follows: a
  marker says when a release came out, not when a project moved to it, so for a project that upgrades later its step
  shows after the line.
- **Every release, from the first.** The first release of `agentrite` on npm, 1.0.0, is from 2026-10-02, and the
  earliest run in the data from 2026-08-19, so every release since the earliest run is every release there is. The
  list is checked against npm alone, with no access to the live data.
- **The npm publication date, not the date this project upgrades.** Most runs on the dashboard are in other
  projects, which upgrade at their own time. The publication date is the same for all of them, and `npm view
  agentrite time` gives it for every release, past ones included.
- **The rule lives in this project's `AGENTS.md`.** Only this project has the dashboard, and moving this project to a
  new release is the moment someone already looks at AgentRite's version here. A release this project skips is
  missing from the list only until
  the next upgrade, which adds every release since the last one listed.
- **The table drops the project.** The kit's files sit at the same path in every project that installs it, and the
  question is which of them sessions read. The project selector of requirement 2 is where a single project is
  chosen.
- **The minimum number of runs is 3, fixed in the dashboard.** In the data up to 2026-12-11, a week has tens to
  hundreds of runs, and the cells of a role in a week with fewer than 3 are rare roles that appear once, quiet weeks
  of a busy role and harnesses barely used yet. A minimum of 3 removes those points and leaves the lines of the main
  roles nearly whole; 5 would also remove quiet but real weeks. A selector for the minimum was not asked for.
- **The run counts are a chart of their own.** Grafana's tooltip shows a point's value and not a second number
  beside it, so the count is either a series of its own or a panel of its own. Count series inside the three charts
  were rejected: they would double the lines that requirement 3 keeps few. The fourth chart uses the selectors and
  the role names of the three, so a week is read across all four.
- **A project is the last segment of its path.** The stored path differs per device and per sandbox home, so one
  repository has several. The last segment, which the `harness-usage` dashboard and the README already use, files
  them as one. The limitation that follows: two repositories with the same directory name are one project here.

## Non-goals

- Recording which version of AgentRite each run had installed
- Comparing harnesses with one another on one chart
- Changing what 0012 records, the `harness-usage reads` command or its contract with AgentRite
- Deploying the dashboard to the server, which is the human's step

## Beyond the request

1. A selector for the minimum number of runs of requirement 5, as a text box on the dashboard. It costs a dashboard
   variable used by three queries. Without it, changing the minimum is an edit to the dashboard file.
2. A check in the project's tests that the release list of requirement 6 holds the version of `agentrite` in
   `package.json`, so a missed upgrade fails a test and not only a review. It costs a test that reads the dashboard
   file. Without it, a missing release shows as a step with no marker, and is added when noticed.
