import { openNewMapModal } from './new-map-modal.js';

export function openProjectsModal({ chunks, onOpenMap }) {
  return openNewMapModal({ initialTab: 'projects', chunks, onOpenMap });
}
