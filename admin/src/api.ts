import { createClient } from '@web/http';
import type { Device, Texture } from '@web/types';
import type { Admin, AiModel, LogEntry, Me, Order, Settings, UserDetails, UserRow } from './types';

let loggedOut = () => {};
export const onLoggedOut = (fn: () => void) => void (loggedOut = fn);
const { request } = createClient('/api/admin/auth/refresh', () => loggedOut());
const post = (url: string, body: unknown = {}) => request<{ ok: true }>('POST', `/api/admin${url}`, body);

export const api = {
  login: (body: { email: string; password: string }) => post('/auth/login', body),
  logout: () => post('/auth/logout'),
  forgot: (email: string) => post('/auth/forgot', { email }),
  reset: (body: { token: string; password: string }) => post('/auth/reset', body),
  me: () => request<Me>('GET', '/api/admin/account/me'),
  changePassword: (body: { current: string; password: string }) => post('/account/password', body),
  devices: () => request<Device[]>('GET', '/api/admin/account/sessions'),
  endDevice: (id: string) => request<{ ok: true }>('DELETE', `/api/admin/account/sessions/${id}`),
  endOtherDevices: () => post('/account/sessions/end-others'),

  admins: () => request<Admin[]>('GET', '/api/admin/admins'),
  removeAdmin: (id: string) => request<{ ok: true }>('DELETE', `/api/admin/admins/${id}`),

  users: (q: { search: string; status: string; page: number }) =>
    request<{ users: UserRow[]; total: number; pageSize: number }>('GET', `/api/admin/users?${new URLSearchParams({ ...q, page: String(q.page) })}`),
  user: (id: string) => request<UserDetails>('GET', `/api/admin/users/${id}`),
  act: (id: string, action: 'block' | 'unblock' | 'end-sessions' | 'send-verification' | 'send-reset') => post(`/users/${id}/${action}`),
  grant: (id: string, body: { quantity: number; endsAt: string }) => post(`/users/${id}/grant`, body),
  endSubscription: (id: string, subscription: string) => post(`/users/${id}/end-subscription`, { id: subscription }),
  freeSlot: (id: string, body: { subscriptionId: string; projectId: string }) => post(`/users/${id}/free-slot`, body),

  orders: (page: number) => request<{ orders: Order[]; total: number; pageSize: number }>('GET', `/api/admin/orders?page=${page}`),
  log: () => request<LogEntry[]>('GET', '/api/admin/log'),
  textures: () => request<Texture[]>('GET', '/api/admin/assets'),
  addTexture: (file: File) => {
    const form = new FormData();
    form.append('file', file, file.name);
    return request<Texture>('POST', '/api/admin/assets', form);
  },
  changeTexture: (id: string, body: Partial<Pick<Texture, 'name' | 'tile_width'>>) => request<Texture>('PATCH', `/api/admin/assets/${id}`, body),
  removeTexture: (id: string) => request<{ ok: true }>('DELETE', `/api/admin/assets/${id}`),
  settings: () => request<Settings>('GET', '/api/admin/settings'),
  saveSettings: (body: Partial<Settings>) => request<Settings>('PATCH', '/api/admin/settings', body),
  aiModels: () => request<AiModel[]>('GET', '/api/admin/ai/models'),
};
