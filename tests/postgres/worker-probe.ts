import {runRuntimeProbe} from '../../apps/api/src/runtime-probe'
import type {RuntimeProbeBindings} from '../../apps/api/src/runtime-probe'

export default {
  fetch(_request:Request,env:RuntimeProbeBindings) {
    return runRuntimeProbe(env)
  },
}
