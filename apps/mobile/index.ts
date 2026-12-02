import { registerRootComponent } from 'expo';
import App from './App';
import { installWebAlert } from './src/lib/web-alert';

installWebAlert();

// Registers the root component for native (AppRegistry) and web (mounts into #root).
registerRootComponent(App);
