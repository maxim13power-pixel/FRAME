import React, { useState } from 'react';
import {
Box, Container, Typography, useMediaQuery, useTheme,
Drawer, IconButton, List, ListItem, ListItemButton,
ListItemIcon, ListItemText, Divider, Tooltip, Avatar,//InputAdornment
} from '@mui/material';
//import SearchIcon from '@mui/icons-material/Search';
import MenuIcon from '@mui/icons-material/Menu';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import HomeWorkIcon from '@mui/icons-material/HomeWork';
import SellIcon from '@mui/icons-material/Sell';
import CalculateIcon from '@mui/icons-material/Calculate';
import HelpIcon from '@mui/icons-material/Help';
import HandshakeIcon from '@mui/icons-material/Handshake';
import SettingsIcon from '@mui/icons-material/Settings';
import SpaceDashboardIcon from '@mui/icons-material/SpaceDashboard';
import PersonIcon from '@mui/icons-material/Person';
// ⭐ Отчёты временно скрыты
// import DescriptionIcon from '@mui/icons-material/Description';
import BarChartIcon from '@mui/icons-material/BarChart';
import InventoryIcon from '@mui/icons-material/Inventory';
import GroupsIcon from '@mui/icons-material/Groups';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings'; // ⭐ №457
import { Outlet,useNavigate, useLocation } from 'react-router-dom';
import AppHeader from '../components/AppHeader';
import BottomNav from '../components/BottomNav';
import DrawerMenu from '../components/DrawerMenu';
import { MobileHeaderProvider } from '../contexts/MobileHeaderContext';
import Logo from '../components/Logo'; // компонент логотипа
import TariffChip from '../components/TariffChip'; // ⭐ №462: чип тарифа в меню
import { useAuth } from '../contexts/AuthContext';

// Цвета для пунктов меню
const menuColors = [
  '#1976d2', '#2e7d32', '#ed6c02', '#9c27b0',
  '#d32f2f', '#0288d1', '#7b1fa2', '#546e7a',
];

const menuItems = [
  { label: 'Главная', path: '/', icon: <SpaceDashboardIcon /> },
  { label: 'Объекты', path: '/objects', icon: <HomeWorkIcon /> },
  { label: 'Бригады', path: '/brigades', icon: <GroupsIcon /> },
  { label: 'Справочник цен', path: '/price-list', icon: <SellIcon /> },
  { label: 'Аренда', path: '/rentals', icon: <HandshakeIcon /> },
  { label: 'Склад', path: '/warehouse', icon: <InventoryIcon /> },
  { label: 'Калькуляторы', path: '/calculators', icon: <CalculateIcon /> },
  { label: 'Аналитика', path: '/analytics', icon: <BarChartIcon /> },
  // ⭐ Отчёты временно скрыты
  // { label: 'Отчёты', path: '/reports', icon: <DescriptionIcon /> },
  { label: 'Настройки', path: '/settings', icon: <SettingsIcon /> },
  { label: 'Помощь', path: '/help', icon: <HelpIcon /> },
];

const Dashboard: React.FC = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const navigate = useNavigate();
const location = useLocation();

// ⭐ Сквозная полоса под шапкой показывается во всех разделах, кроме «Главной»
const isHome = location.pathname === '/' || location.pathname === '/home';
// Высота шапки бокового меню: padding 12 + логотип 40 + padding 12.
// По ней выравниваем полосу, чтобы она продолжала Divider сайдбара.
const SIDEBAR_HEADER_H = 64;

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [bottomNavValue, setBottomNavValue] = useState('objects');
  const { user } = useAuth(); // ⭐ для иконки профиля в свёрнутом rail

  // ⭐ №457: пункт «Админка» видит только глобальный администратор
  const visibleMenuItems =
    user?.role === 'ADMIN'
      ? [...menuItems, { label: 'Админка', path: '/admin', icon: <AdminPanelSettingsIcon /> }]
      : menuItems;

  const handleNavigate = (path: string) => {
    navigate(path);
  };

  const handleBottomNavChange = (newValue: string) => {
    setBottomNavValue(newValue);
  };

  const handleLogoClick = () => {
    // ⭐ №424: логотип ведёт на «Главную» приложения. Раньше открывал канал в MAX —
    // тап по своему же логотипу не должен уводить в сторонний мессенджер.
    navigate('/home');
  };



  const sidebarWidth = 240;

  return (
    <MobileHeaderProvider>
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default', position: 'relative' }}>
      {/* Мобильная шапка */}
      {isMobile && (
        <AppHeader onMenuClick={() => setDrawerOpen(true)} />
      )}

      {/* Мобильное выезжающее меню */}
      {isMobile && (
        <DrawerMenu open={drawerOpen} onClose={() => setDrawerOpen(false)} onNavigate={handleNavigate} />
      )}

      {/* Десктопное боковое меню */}
      {!isMobile && (
        <Drawer
          variant="persistent"
          anchor="left"
          open={sidebarOpen}
          sx={{
            width: sidebarOpen ? sidebarWidth : 0,
            flexShrink: 0,
            transition: theme.transitions.create('width', {
              easing: theme.transitions.easing.easeInOut,
              duration: theme.transitions.duration.standard,
            }),
            '& .MuiDrawer-paper': {
              width: sidebarWidth,
              boxSizing: 'border-box',
              bgcolor: '#fff',
              borderRight: '1px solid #e0e0e0',
              display: 'flex',
              flexDirection: 'column',
              borderRadius: '0 12px 12px 0',
            },
          }}
        >
          {/* Логотип сверху */}
          <Box sx={{ p: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Logo size="small" onClick={handleLogoClick} />
          
         
          {/* Кнопка скрытия меню */}
          
            <IconButton 
            onClick={() => setSidebarOpen(false)}
              sx={{
              bgcolor: 'rgba(0, 0, 0, 0.06)',   // светло-серый фон всегда
              '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.10)' }
              }}
              >
               <ChevronLeftIcon />
            </IconButton>
          </Box>
          <Divider />
          {/* Пункты меню */}
                 <List sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto' }}>
            {visibleMenuItems.map((item, index) => (
              <ListItem key={item.path} disablePadding>
                <ListItemButton onClick={() => handleNavigate(item.path)}>
                  <ListItemIcon sx={{ color: menuColors[index % menuColors.length] }}>
                    {item.icon}
                  </ListItemIcon>
                  <ListItemText primary={item.label} />
                </ListItemButton>
              </ListItem>
            ))}
    </List>
      {/* ⭐ Шаг 67 / №184: профиль внизу раскрытого меню ведёт в «Настройки» (это «я»),
          а не в «Участники» — управление командой живёт в карточке объекта и в «Моей команде». */}
      <Box sx={{ mt: 'auto' }}>
        <Divider />
        <ListItemButton
          onClick={() => navigate('/settings')}
          aria-label="Профиль и настройки"
          sx={{ py: 1.5, px: 2, gap: 1.5, alignItems: 'flex-start', '&:hover': { bgcolor: 'rgba(25, 118, 210, 0.08)' } }}
        >
        <ListItemIcon sx={{ minWidth: 40 }}>
          <Avatar sx={{ width: 36, height: 36, bgcolor: '#1976d2', fontSize: '1rem', fontWeight: 700 }}>
            {user?.name?.[0]?.toUpperCase() || <PersonIcon />}
          </Avatar>
        </ListItemIcon>
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: 600, color: '#04164b' }}>
              {user?.name || 'Пользователь'}
            </Typography>
            <Typography variant="caption" noWrap sx={{ color: 'text.secondary', display: 'block' }}>
              {user?.email || user?.phone || ''}
            </Typography>
            {/* ⭐ №462: чип тарифа под именем и email */}
            <Box sx={{ mt: 0.5, display: 'flex' }}>
              <TariffChip />
            </Box>
          </Box>
      </ListItemButton>
    </Box>
  </Drawer>
   )}
   {/* ⭐ Десктоп: свёрнутый rail-сайдбар (узкая полоса 64px) */}
   {!isMobile && !sidebarOpen && (
     <Box
            sx={{
              width: 64,
              flexShrink: 0,
              // ⭐ Шаг 66: rail НЕ ездит при скролле (sticky на всю высоту экрана)
              position: 'sticky',
              top: 0,
              height: '100vh',
              alignSelf: 'flex-start',
              // ⭐ Шаг 67: автоподгонка по высоте — если контент не влезает,
              // rail скроллится ВНУТРИ себя, ничего не обрезается
              maxHeight: '100vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
         bgcolor: '#fff',
         borderRight: '1px solid #e0e0e0',
         display: 'flex',
         flexDirection: 'column',
         alignItems: 'center',
         py: 1.5,
         borderRadius: '0 12px 12px 0',
       }}
     >
       {/* Бургер сверху — раскрыть меню */}
       <IconButton
         onClick={() => setSidebarOpen(true)}
         aria-label="Открыть меню"
         sx={{
           bgcolor: 'rgba(0, 0, 0, 0.06)',
           '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.10)' },
           mb: 1.5,
         }}
       >
         <MenuIcon />
       </IconButton>
       <Divider sx={{ width: '70%', mb: 1.5 }} />
       {/* Иконки без подписей + tooltips */}
       <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {visibleMenuItems.map((item) => {
          const active = location.pathname === item.path || location.pathname.startsWith(item.path + '/');
          return (
            <Tooltip key={item.path} title={item.label} placement="right" arrow>
              <IconButton
                onClick={() => handleNavigate(item.path)}
                aria-label={item.label}
                sx={{
                  mb: 0.75,
                  color: '#616161',
                  bgcolor: active ? 'rgba(25, 118, 210, 0.12)' : 'transparent',
                  '&:hover': { bgcolor: active ? 'rgba(25, 118, 210, 0.18)' : 'rgba(0, 0, 0, 0.06)' },
                }}
              >
                {item.icon}
              </IconButton>
            </Tooltip>
          );
        })}
            </Box>
            {/* ⭐ Шаг 66 / №184: иконка пользователя внизу свёрнутого rail ведёт в «Настройки»
                (профиль = «я»), а «Моя команда» — ссылкой из настроек. */}
            <Divider sx={{ width: '70%', my: 1 }} />
            <Tooltip title={user?.name || 'Профиль и настройки'} placement="right" arrow>
              <IconButton onClick={() => navigate('/settings')} aria-label="Профиль и настройки">
                <Avatar sx={{ width: 32, height: 32, bgcolor: '#1976d2', fontSize: '0.9rem', fontWeight: 700 }}>
                  {user?.name?.[0]?.toUpperCase() || <PersonIcon />}
                </Avatar>
              </IconButton>
            </Tooltip>
          </Box>
        )}

      {/* ⭐ Сквозная полоса под шапкой на всю ширину экрана.
          Слева её продолжает Divider сайдбара, справа она уходит через контент.
          Показываем во всех разделах, кроме «Главной» (там чистая страница).
          zIndex 0 + position absolute: контент (Container relative) рисуется поверх,
          а сам сайдбар (z-index 1200) перекрывает полосу слева своей собственной линией. */}
      {!isMobile && !isHome && (
        <Box
          aria-hidden
          sx={{
            position: 'absolute',
            top: `${SIDEBAR_HEADER_H}px`,
            left: 0,
            right: 0,
            height: '1px',
            bgcolor: 'rgba(0, 0, 0, 0.12)',
            zIndex: 0,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Основная область контента */}
   <Box
     component="main"
     sx={{
       flexGrow: 1,
       minWidth: 0,
     }}
   >

        <Container
          maxWidth={false}
          sx={{
            mt: { xs: 10, md: 3 },
            mb: { xs: 8, md: 4 },
            px: { xs: 2, md: 3 },
            position: 'relative',
          }}
        >
          {/* Строка поиска и кнопка добавления (только для десктопа) */}
 

<Outlet />
        </Container>
      </Box>

      {/* Мобильная нижняя навигация */}
      {isMobile && (
        <BottomNav value={bottomNavValue} onChange={handleBottomNavChange} />
      )}
      {/* Модалка добавления объекта (адаптивная) */}
    </Box>
    </MobileHeaderProvider>
  );
};

export default Dashboard;