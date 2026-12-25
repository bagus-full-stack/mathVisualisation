import { computeImage, type ImageJob } from "./image-algos.ts"

onmessage = (e: MessageEvent<ImageJob>) => postMessage(computeImage(e.data))
