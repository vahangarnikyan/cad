import type { Billing, DetectionResult, Device, Floor, FloorDesign, LoadedProject, Me, Project, ProjectSummary, ProjectType, Texture } from './types';
import { createClient } from './http';

let loggedOut = () => {};
/** What happens when the login has ended. */
export const onLoggedOut = (fn: () => void) => void (loggedOut = fn);
const { request, keepFresh } = createClient('/api/auth/refresh', () => loggedOut());
export { keepFresh };
const ok = (method: string, url: string, body?: unknown) => request<{ ok: true }>(method, url, body);

function fileForm(file: Blob, name: string) {
  const form = new FormData();
  form.append('file', file, name);
  return form;
}

export const api = {
  listProjects: () => request<ProjectSummary[]>('GET', '/api/projects'),
  createProject: (body: { name: string; type: ProjectType; floors: { name: string; ceilingHeight: number }[] }) =>
    request<LoadedProject>('POST', '/api/projects', body),
  getProject: (id: string) => request<LoadedProject>('GET', `/api/projects/${id}`),
  patchProject: (id: string, body: { name?: string; settings?: Project['settings'] }) => request('PATCH', `/api/projects/${id}`, body),
  deleteProject: (id: string) => request('DELETE', `/api/projects/${id}`),
  makeEditable: (id: string) => ok('POST', `/api/projects/${id}/make-editable`, {}),
  uploadPlot: (id: string, file: Blob, name: string) =>
    request<Pick<Project, 'plot_file' | 'plot_width' | 'plot_height'>>('POST', `/api/projects/${id}/plot`, fileForm(file, name)),
  addFloor: (projectId: string, body: { name: string; ceilingHeight: number; index: number; scale?: number | null; design?: FloorDesign }) =>
    request<Floor>('POST', `/api/projects/${projectId}/floors`, body),
  deleteFloor: (id: string) => request('DELETE', `/api/floors/${id}`),
  patchFloor: (id: string, body: Partial<Pick<Floor, 'name' | 'ceiling_height' | 'scale' | 'design'>>) => request('PATCH', `/api/floors/${id}`, body),
  uploadPlan: (id: string, file: Blob, name: string) =>
    request<Pick<Floor, 'plan_file' | 'plan_width' | 'plan_height'>>('POST', `/api/floors/${id}/plan`, fileForm(file, name)),
  detectWalls: (id: string) => request<DetectionResult>('POST', `/api/floors/${id}/detect-walls`, {}),

  assets: () => request<Texture[]>('GET', '/api/assets'),
  addAsset: (file: Blob, name: string) => request<Texture>('POST', '/api/assets', fileForm(file, name)),
  changeAsset: (id: string, body: Partial<Pick<Texture, 'name' | 'tile_width'>>) => request<Texture>('PATCH', `/api/assets/${id}`, body),
  removeAsset: (id: string) => ok('DELETE', `/api/assets/${id}`),

  login: (body: { email: string; password: string }) => ok('POST', '/api/auth/login', body),
  logout: () => ok('POST', '/api/auth/logout', {}),
  register: (body: { email: string; password: string; name: string }) => ok('POST', '/api/auth/register', body),
  resend: (body: { email: string; password: string }) => ok('POST', '/api/auth/resend', body),
  verify: (token: string) => ok('POST', '/api/auth/verify', { token }),
  confirmEmail: (token: string) => ok('POST', '/api/auth/confirm-email', { token }),
  forgot: (email: string) => ok('POST', '/api/auth/forgot', { email }),
  reset: (body: { token: string; password: string }) => ok('POST', '/api/auth/reset', body),

  me: () => request<Me>('GET', '/api/account/me'),
  rename: (name: string) => ok('PATCH', '/api/account/me', { name }),
  changePassword: (body: { current: string; password: string }) => ok('POST', '/api/account/password', body),
  changeEmail: (body: { email: string; password: string }) => ok('POST', '/api/account/email', body),
  devices: () => request<Device[]>('GET', '/api/account/sessions'),
  endDevice: (id: string) => ok('DELETE', `/api/account/sessions/${id}`),
  endOtherDevices: () => ok('POST', '/api/account/sessions/end-others', {}),
  deleteAccount: (password: string) => ok('POST', '/api/account/delete-account', { password }),

  billing: () => request<Billing>('GET', '/api/billing'),
  createOrder: (body: { kind: 'new'; period: 'month' | 'year'; quantity: number; projectIds: string[] } | { kind: 'add'; quantity: number }) =>
    request<{ id: string; ref: string }>('POST', '/api/billing/orders', body),
  getOrder: (id: string) => request<{ id: string; status: 'pending' | 'paid' | 'refunded' }>('GET', `/api/billing/orders/${id}`),
  fakePay: (id: string) => ok('POST', `/api/billing/orders/${id}/fake-pay`, {}),
};
