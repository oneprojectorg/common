import { getHandler } from '@op/workflows';

// Each request runs one Inngest step; a ballot read on a cold instance first loads OpenCV.
export const maxDuration = 120;

// Mounts the handler for our @op/workflows package to handle event-driven workflows and tasks
export const { GET, POST, PUT } = getHandler();
