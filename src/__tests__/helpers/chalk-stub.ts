/**
 * chalk v5 is ESM-only and the test suite compiles to CJS, so importing anything
 * that reaches `core/logger.ts` blows up on `import ansiStyles from '#ansi-styles'`.
 *
 * This stub is an identity function that accepts any chain (`chalk.bold.cyan(s)`)
 * and returns the string unchanged. Mapped in place of chalk by jest.config.cjs.
 */

type ChalkLike = ((value: string) => string) & { [key: string]: ChalkLike }

function makeStub(): ChalkLike {
  const identity = ((value: string) => value) as ChalkLike
  return new Proxy(identity, {
    get: (target, prop) => (prop in target ? (target as never)[prop] : makeStub()),
  })
}

export default makeStub()
