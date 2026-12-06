import React from 'react';
import { createPortal } from 'react-dom';

export interface ModalPortalProps {
  children: React.ReactNode;
}

/**
 * Renders modal overlays directly into document.body so fixed positioning
 * is never constrained by ancestor CSS transforms (e.g. .animate-page-enter).
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({ children }) => {
  if (typeof document === 'undefined') {
    return null;
  }
  return createPortal(children, document.body);
};
