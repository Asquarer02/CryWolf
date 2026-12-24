# Contributing

You need Node 24. Run `npm ci` once, then:

| Task                                  | Command             |
| ------------------------------------- | ------------------- |
| Run the tests                         | `npm test`          |
| Check linting and formatting          | `npm run lint`      |
| Fix formatting and safe lint problems | `npm run format`    |
| Check types                           | `npm run typecheck` |
| Build the action                      | `npm run build`     |

GitHub runs the action straight from `dist/`, so run `npm run build` and commit the result whenever you change `src/`, the version or a dependency. CI fails if `dist/` is out of date.

Tests run the whole action through `runAction` and replace only the outside world, such as the GitHub runner. See `test/action.test.ts`.

## The study data

`npm run study-data` prepares the public human ratings that the grader is tested against. The data must never be committed. See [`lab/study-data`](lab/study-data/README.md).
