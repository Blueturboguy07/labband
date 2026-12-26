// Every element of the app is made here (tsconfig.json, jsxImportSource). Elements of the page get their texts in the language of the user.
// The components themselves see English only.
import { Fragment, jsx as one, jsxs as many } from 'react/jsx-runtime'
import { say } from './index'
export type { JSX } from 'react/jsx-runtime'
export { Fragment }

const page = (type: unknown) => typeof type === 'string' || type === Fragment
export const jsx: typeof one = (type, props, key) => one(type, page(type) ? say(props, type) : props, key)
export const jsxs: typeof many = (type, props, key) => many(type, page(type) ? say(props, type) : props, key)
