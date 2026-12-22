import type { AiModel, AppSettings, DetectionResult, Floor, FloorDesign, Project, ProjectSummary, ProjectType } from './types';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error('The server is not reachable.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data as T;
}

function fileForm(file: Blob, name: string) {
  const form = new FormData();
  form.append('file', file, name);
  return form;
}

export const api = {
  listProjects: () => request<ProjectSummary[]>('GET', '/api/projects'),
  createProject: (body: { name: string; type: ProjectType; floors: { name: string; ceilingHeight: number }[] }) =>
    request<Project>('POST', '/api/projects', body),
  getProject: (id: string) => request<Project>('GET', `/api/projects/${id}`),
  patchProject: (id: string, body: { name?: string; settings?: Project['settings'] }) => request('PATCH', `/api/projects/${id}`, body),
  deleteProject: (id: string) => request('DELETE', `/api/projects/${id}`),
  uploadPlot: (id: string, file: Blob, name: string) =>
    request<Pick<Project, 'plot_file' | 'plot_width' | 'plot_height'>>('POST', `/api/projects/${id}/plot`, fileForm(file, name)),
  addFloor: (projectId: string, body: { name: string; ceilingHeight: number; index: number; scale?: number | null; design?: FloorDesign }) =>
    request<Floor>('POST', `/api/projects/${projectId}/floors`, body),
  deleteFloor: (id: string) => request('DELETE', `/api/floors/${id}`),
  patchFloor: (id: string, body: Partial<Pick<Floor, 'name' | 'ceiling_height' | 'scale' | 'design'>>) => request('PATCH', `/api/floors/${id}`, body),
  uploadPlan: (id: string, file: Blob, name: string) =>
    request<Pick<Floor, 'plan_file' | 'plan_width' | 'plan_height'>>('POST', `/api/floors/${id}/plan`, fileForm(file, name)),
  getSettings: () => request<AppSettings>('GET', '/api/settings'),
  patchSettings: (body: { aiModel: string | null }) => request<AppSettings>('PATCH', '/api/settings', body),
  listAiModels: () => request<AiModel[]>('GET', '/api/ai/models'),
  detectWalls: (id: string) => request<DetectionResult>('POST', `/api/floors/${id}/detect-walls`, {}),
};
