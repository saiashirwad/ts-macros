import type { Program } from "../src/program.ts"
import { createTarget, emitTextProgram } from "./ecmascript.ts"

const typescript = createTarget(true)
const javascript = createTarget(false)

export const emitTs = (program: Program<unknown>): string => emitTextProgram(program, typescript)
export const emitJs = (program: Program<unknown>): string => emitTextProgram(program, javascript)
