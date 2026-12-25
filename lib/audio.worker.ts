import { compute, type Job } from "./audio-algos.ts"

onmessage = (e: MessageEvent<Job>) => postMessage(compute(e.data))
