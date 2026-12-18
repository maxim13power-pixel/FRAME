import { Box } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { CONTACT_LINKS } from '../utils/contacts';

export default function LandingFooter() {
  const handleContactClick = (href: string) => {
    if (!href.startsWith('mailto:')) return;
    const address = href.slice('mailto:'.length);
    // Если почтового клиента нет, mailto молчит — кладём адрес в буфер.
    void navigator.clipboard?.writeText(address).catch(() => undefined);
  };

  return (
    <Box component="footer" className="fl-footer">
      <Box className="fl-container fl-footer-row">
        <Box className="fl-footer-brand">
          <Box component="img" src="/images/frame-logo2.svg" alt="" />
          <span>FRAME © 2026</span>
        </Box>

        <Box className="fl-footer-links">
          <Box component={RouterLink} to="/terms">
            Условия
          </Box>
          <Box component={RouterLink} to="/privacy">
            Конфиденциальность
          </Box>
        </Box>

        <Box className="fl-footer-contacts">
          <span className="fl-footer-contacts-label">Связаться:</span>
          {CONTACT_LINKS.map((contact) => {
            const isMail = contact.href.startsWith('mailto:');
            return (
              <Box
                component="a"
                key={contact.label}
                href={contact.href}
                title={isMail ? `Написать на ${contact.href.replace('mailto:', '')}` : undefined}
                onClick={() => handleContactClick(contact.href)}
                {...(isMail ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
              >
                {contact.label}
              </Box>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}
