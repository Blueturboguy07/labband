// The same as jsx-runtime.ts for "npm run dev".
import { Fragment, jsxDEV as dev } from 'react/jsx-dev-runtime'
import { say } from './index'
export type { JSX } from 'react/jsx-dev-runtime'
export { Fragment }

export const jsxDEV: typeof dev = (type, props, ...rest) => dev(type, typeof type === 'string' || type === Fragment ? say(props, type) : props, ...rest)
