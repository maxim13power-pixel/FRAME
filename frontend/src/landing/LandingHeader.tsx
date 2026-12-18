import { Box, Button } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';
import { CTA_LABEL, LOGIN_LABEL, LOGIN_URL, NAV_LINKS, REGISTER_URL } from './content';

export default function LandingHeader() {
  return (
    <Box component="header" className="fl-header">
      <Box className="fl-container fl-header-row">
        <Box
          component={RouterLink}
          to="/"
          className="fl-brand"
          aria-label="FRAME — на главную"
        >
          <Box component="img" src="/images/frame-logo2.svg" alt="" className="fl-brand-logo" />
          <Box component="span" className="fl-brand-name">
            FRAME
          </Box>
        </Box>

        <Box component="nav" className="fl-nav" aria-label="Основная навигация">
          {NAV_LINKS.map((link) => (
            <Box component="a" key={link.href} href={link.href}>
              {link.label}
            </Box>
          ))}
        </Box>

        <Box className="fl-header-actions">
          <Button
            component={RouterLink}
            to={LOGIN_URL}
            variant="text"
            color="inherit"
            className="fl-btn fl-btn-link"
          >
            {LOGIN_LABEL}
          </Button>
          <Button
            component={RouterLink}
            to={REGISTER_URL}
            variant="contained"
            disableElevation
            className="fl-btn fl-header-cta"
          >
            {CTA_LABEL}
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
