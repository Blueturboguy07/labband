import type { ComponentType } from 'react'
import { bx } from './state'
import { newKeys } from './song'
import { ChoosePattern, DrumMachine, InsertPattern } from './drum'
import { Instruments } from './play'
import { Looper, NewLooper, Sampler } from './pads'
import { AddSample, Beats, KitList, Palette, Sounds } from './browse'

type Slot = ComponentType<{ close: () => void }>
const NewInstrument: Slot = ({ close }) => <KitList close={close} pick={inst => { bx.reset(); newKeys(inst) }} />
// Closing a slot also closes its sub screens and popups.
const wrap = (C: Slot): Slot => ({ close }) => <C close={() => { bx.set({ pop: '', tab: '', view: '', editing: false }); close() }} />
export const slots = Object.fromEntries(Object.entries({ drumMachine: DrumMachine, insertPattern: InsertPattern, choosePattern: ChoosePattern, virtualInstruments: Instruments, newInstrument: NewInstrument, sampler: Sampler, looper: Looper, newLooper: NewLooper, sounds: Sounds, beats: Beats, addSample: AddSample, palette: Palette } as Record<string, Slot>).map(([k, C]) => [k, wrap(C)]))
