---
'@pdfbastion/core': minor
---

Run pipelines and recipes in a worker pool (Web Workers in browsers, `worker_threads` in Node),
configured with `configure({ workers })`. Input and result bytes are transferred, progress and
warnings are forwarded, and aborting or a timeout terminates the worker running the job. Runs fall
back to the calling thread when workers are disabled or unavailable.
