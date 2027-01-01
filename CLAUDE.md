# Testing and deploying

A push to `main` goes live without waiting for the tests:

```
push to main ─┬─► pages.yml   type check, build, size check ──► live
              └─► test.yml    every test, on nine machines ──► if one fails: an issue, "Tests fail on main"
```

The full suite takes minutes and keeps growing, and waiting for it held up every deploy. So a broken change can be live for a while. We accept that, notice it quickly, and take the change back.

## Before you push

Run the tests that your change might affect, not all of them. You are trusted to choose.

- `node --test tests/pace.test.mjs tests/solid-front.test.mjs` runs only those files.
- `grep -l "src/pace" tests/*.test.mjs` finds the tests that load a file directly. Also think of whoever imports that file, and look through the names in `tests/` for the feature.
- Run more if the change reaches far: `src/rules/` (both players must work out the same game), saved runs, or anything that most of the game imports. If you can't tell what it affects, run `pnpm test`.
- Run `npx tsc --noEmit`. A type error still stops the deploy.
- A change to documentation alone needs no tests.

Say in your summary which tests you ran. Don't claim that all of them pass if you ran a part.

## After you push

Look at the "Test the game" run of your commit once it is done. Each push has its own run, and no later push cancels it.

If it fails:

1. See whether your commit did it, or whether the one before already failed.
2. **Players are affected, or the fix is not obvious:** take it back first with `git revert <commit>` and push. That deploys the earlier state like any other change. Then fix it in peace.
3. **The fix is small and clear:** push the fix.
4. Close the issue once the tests pass again. While it is open, further failures open no new one.

Never skip or loosen a test to make it pass.

## Keeping the tests fast

`test.yml` shares the test files out among nine machines with `--test-shard`. A file is never split, so the longest one sets the pace. Put new tests into a file of their own or a short one, and split a file that runs for more than a minute and a half. If all machines have grown slow, raise the number in `part` and in the command together.

If the site is down and a deploy is too slow, the owner can go back to an earlier version in Cloudflare's dashboard, under the Worker `montante`, Deployments. Revert the commit as well, or the next push puts it back.
