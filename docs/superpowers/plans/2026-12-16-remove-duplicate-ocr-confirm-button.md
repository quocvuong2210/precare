# Remove Duplicate OCR Confirm Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the duplicate bottom-right `"Xác nhận & Lưu hồ sơ"` button in `Step3Approval.tsx`, keeping `"Xác nhận & Đồng bộ vào Hồ sơ bệnh nhân"` in the right-hand confirmation card.

**Architecture:** Single-file UI cleanup in `web_doctor/src/components/ocr-workflow/Step3Approval.tsx`. No state, handler, or API changes.

**Tech Stack:** React 18, TypeScript, Vite.

---

### Task 1: Remove duplicate confirm button in `Step3Approval.tsx`

**Files:**
- Modify: `web_doctor/src/components/ocr-workflow/Step3Approval.tsx:718-753`

- [ ] **Step 1: Remove the bottom-right confirm button block**

Remove lines 728–752 (`{(() => { ... 'Confirm and save record' : 'Xác nhận & Lưu hồ sơ' ... })()}`), keeping the `"Xem lại đối chiếu OCR"` button in the bottom bar.

- [ ] **Step 2: Verify TypeScript and production build**

Run in `web_doctor/`:
```powershell
npx tsc --noEmit; if ($?) { npm run build }
```
Expected: Exit code 0 with no TypeScript or Vite build errors.
