'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('cadenceDesktop', {
  isElectron: true,
  platform: process.platform
});
