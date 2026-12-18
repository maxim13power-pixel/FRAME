// frontend/src/components/LegalDialog.tsx
// ⭐ №441: документы (условия/политика) показываем ВНУТРИ приложения, в модалке.
// Раньше ссылки уводили на другую вкладку/страницу: в установленном PWA человек
// попадал в браузер и не мог вернуться в приложение, а в SPA-переходе терял форму.
import React from 'react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { OPERATOR_DETAILS, TERMS_SECTIONS } from '../pages/Terms';
import { PRIVACY_SECTIONS } from '../pages/Privacy';

export type LegalDoc = 'terms' | 'privacy';

interface Props {
  doc: LegalDoc | null;
  onClose: () => void;
}

const TITLES: Record<LegalDoc, string> = {
  terms: 'Условия обслуживания',
  privacy: 'Политика конфиденциальности',
};

const LegalDialog: React.FC<Props> = ({ doc, onClose }) => {
  const sections = doc === 'privacy' ? PRIVACY_SECTIONS : TERMS_SECTIONS;
  const title = doc ? TITLES[doc] : '';

  return (
    <Dialog open={Boolean(doc)} onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle sx={{ pr: 6 }}>
        {title}
        <IconButton
          onClick={onClose}
          aria-label="Закрыть документ"
          sx={{ position: 'absolute', right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
          Редакция от 19.09.2026
        </Typography>
        {sections.map((s) => (
          <Box key={s.title} sx={{ mb: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{s.title}</Typography>
            <Typography variant="body2" color="text.secondary">{s.text}</Typography>
          </Box>
        ))}
        <Box sx={{ mb: 1 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Оператор персональных данных</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>
            {OPERATOR_DETAILS}
          </Typography>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: 'none' }}>Закрыть</Button>
      </DialogActions>
    </Dialog>
  );
};

export default LegalDialog;
