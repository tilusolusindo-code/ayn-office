import {defineConfig} from 'vitest/config'

export default defineConfig({
  test:{include:['tests/browser-rehearsal/native-document-concept-preview.test.ts'],maxWorkers:1,fileParallelism:false},
})
