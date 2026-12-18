export const PROJECTS_PATH = '/projects';

export const NEW_PROJECT_PATH = `${PROJECTS_PATH}/new`;

export const getProjectPath = (slug: string) => `${PROJECTS_PATH}/${slug}`;
