/// <reference types="vite/client" />
import { publicWeb } from './worker'

const snapshots=Object.values(import.meta.glob('./.demo-snapshots/*.json',{eager:true,import:'default'}))
export default {fetch:publicWeb(snapshots)}
