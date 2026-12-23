import { createServerFn } from '@tanstack/react-start'
import { prepare, submit, view } from './forecast.server'

export const openSession = createServerFn({ method: 'POST' }).handler(() =>
  prepare(),
)
export const submitForecast = createServerFn({ method: 'POST' }).handler(() =>
  submit(),
)
export const readForecast = createServerFn({ method: 'GET' }).handler(() =>
  view(),
)
