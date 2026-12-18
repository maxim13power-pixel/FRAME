import { Box, Button } from '@mui/material';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import { Link as RouterLink } from 'react-router-dom';
import { CTA_LABEL, REGISTER_URL } from './content';

export default function StickyCta() {
  return (
    <Box className="fl-sticky-cta">
      <Button
        component={RouterLink}
        to={REGISTER_URL}
        variant="contained"
        disableElevation
        className="fl-btn"
        endIcon={<ArrowForwardRoundedIcon />}
      >
        {CTA_LABEL}
      </Button>
    </Box>
  );
}
