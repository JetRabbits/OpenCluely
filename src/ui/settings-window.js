document.addEventListener('DOMContentLoaded', () => {    
    const logger = {
        info: (...args) => console.log('[SettingsWindowUI]', ...args)
    };

    // Get DOM elements
    const speechProviderSelect = document.getElementById('speechProvider');
    const azureKeyInput = document.getElementById('azureKey');
    const azureRegionInput = document.getElementById('azureRegion');
    const whisperCommandInput = document.getElementById('whisperCommand');
    const whisperModelInput = document.getElementById('whisperModel');
    const whisperLanguageInput = document.getElementById('whisperLanguage');
    const whisperDeviceSelect = document.getElementById('whisperDevice');
    const whisperCaptureModeSelect = document.getElementById('whisperCaptureMode');
    const whisperResponseTargetSelect = document.getElementById('whisperResponseTarget');
    const whisperSegmentMsInput = document.getElementById('whisperSegmentMs');
    const whisperSilenceHangoverMsInput = document.getElementById('whisperSilenceHangoverMs');
    const whisperMaxUtteranceMsInput = document.getElementById('whisperMaxUtteranceMs');
    const geminiKeyInput = document.getElementById('geminiKey');
    const aiProviderSelect = document.getElementById('aiProvider');
    const openaiKeyInput = document.getElementById('openaiKey');
    const openaiModelInput = document.getElementById('openaiModel');
    const openCodeModelSelect = document.getElementById('openCodeModel');
    const openCodeModelsStatus = document.getElementById('openCodeModelsStatus');
    const refreshOpenCodeModelsButton = document.getElementById('refreshOpenCodeModels');
    const ollamaModelInput = document.getElementById('ollamaModel');
    const ollamaBaseUrlInput = document.getElementById('ollamaBaseUrl');
    const autoAnswerEnabledInput = document.getElementById('autoAnswerEnabled');
    const windowGapInput = document.getElementById('windowGap');
    const llmResponseOpacityInput = document.getElementById('llmResponseOpacity');
    const llmResponseOpacityValue = document.getElementById('llmResponseOpacityValue');
    const codingLanguageSelect = document.getElementById('codingLanguage');
    const activeSkillSelect = document.getElementById('activeSkill');
    const iconGrid = document.getElementById('iconGrid');

    // Check if window.api exists
    if (!window.api) {
        console.error('window.api not available');
        return;
    }

    // Request current settings when window opens
    const requestCurrentSettings = () => {
        if (window.electronAPI && window.electronAPI.getSettings) {
            window.electronAPI.getSettings().then(settings => {
                loadSettingsIntoUI(settings);
                refreshOpenCodeModels(settings.openCodeModel);
            }).catch(error => {
                console.error('Failed to get settings:', error);
            });
        }
    };

    const refreshOpenCodeModels = async (selectedModel = openCodeModelSelect?.value) => {
        if (!openCodeModelSelect || !window.electronAPI?.listOpenCodeModels) return;
        if (openCodeModelsStatus) openCodeModelsStatus.textContent = 'Loading OpenCode model list…';
        try {
            const result = await window.electronAPI.listOpenCodeModels();
            const models = Array.isArray(result?.models) ? result.models : [];
            const selected = selectedModel || 'openai/gpt-6.1-terra-fast';
            openCodeModelSelect.replaceChildren();
            const groups = new Map();
            models.forEach(model => {
                const separator = model.indexOf('/');
                const provider = model.slice(0, separator);
                let group = groups.get(provider);
                if (!group) {
                    group = document.createElement('optgroup');
                    group.label = provider;
                    groups.set(provider, group);
                    openCodeModelSelect.appendChild(group);
                }
                const option = document.createElement('option');
                option.value = model;
                option.textContent = model.slice(separator + 1);
                group.appendChild(option);
            });
            if (selected && !models.includes(selected)) {
                const option = document.createElement('option');
                option.value = selected;
                option.textContent = `${selected} (saved)`;
                openCodeModelSelect.appendChild(option);
            }
            if (selected) openCodeModelSelect.value = selected;
            if (openCodeModelsStatus) {
                openCodeModelsStatus.textContent = result?.success
                    ? `${models.length} OpenCode models found`
                    : (result?.error || 'Could not load OpenCode models');
            }
        } catch (error) {
            if (openCodeModelsStatus) openCodeModelsStatus.textContent = error.message;
        }
    };

    // Function to load settings into UI
    const loadSettingsIntoUI = (settings) => {
        if (settings.speechProvider && speechProviderSelect) speechProviderSelect.value = settings.speechProvider;
        // Always set the input value, even if empty, so the user sees what's
        // currently configured (including env-derived defaults). Previously
        // empty strings were skipped which left stale UI values.
        if (azureKeyInput) azureKeyInput.value = settings.azureKey || '';
        if (azureRegionInput) azureRegionInput.value = settings.azureRegion || '';
        if (whisperCommandInput) whisperCommandInput.value = settings.whisperCommand || '';
        if (whisperModelInput) whisperModelInput.value = settings.whisperModel || '';
        if (whisperLanguageInput) whisperLanguageInput.value = settings.whisperLanguage || '';
        if (whisperDeviceSelect) whisperDeviceSelect.value = settings.whisperDevice || 'auto';
        if (whisperCaptureModeSelect) whisperCaptureModeSelect.value = settings.whisperCaptureMode || 'vad';
        if (whisperResponseTargetSelect) whisperResponseTargetSelect.value = settings.whisperResponseTarget || 'both';
        if (whisperSegmentMsInput) whisperSegmentMsInput.value = settings.whisperSegmentMs || '8000';
        if (whisperSilenceHangoverMsInput) whisperSilenceHangoverMsInput.value = settings.whisperSilenceHangoverMs || '700';
        if (whisperMaxUtteranceMsInput) whisperMaxUtteranceMsInput.value = settings.whisperMaxUtteranceMs || '30000';
        if (geminiKeyInput) geminiKeyInput.value = settings.geminiKey || '';
        if (aiProviderSelect) aiProviderSelect.value = settings.aiProvider || 'gemini';
        if (openaiKeyInput) openaiKeyInput.value = settings.openaiKey || '';
        if (openaiModelInput) openaiModelInput.value = settings.openaiModel || 'gpt-4o-mini';
        if (openCodeModelSelect) {
            const selectedModel = settings.openCodeModel || 'openai/gpt-6.1-terra-fast';
            if (![...openCodeModelSelect.options].some(option => option.value === selectedModel)) {
                const option = document.createElement('option');
                option.value = selectedModel;
                option.textContent = `${selectedModel} (saved)`;
                openCodeModelSelect.appendChild(option);
            }
            openCodeModelSelect.value = selectedModel;
        }
        if (ollamaModelInput) ollamaModelInput.value = settings.ollamaModel || 'llama3.2';
        if (ollamaBaseUrlInput) ollamaBaseUrlInput.value = settings.ollamaBaseUrl || 'http://127.0.0.1:11434';
        if (autoAnswerEnabledInput) autoAnswerEnabledInput.checked = settings.autoAnswerEnabled !== false;
        if (windowGapInput) windowGapInput.value = settings.windowGap || '';
        if (llmResponseOpacityInput) {
            llmResponseOpacityInput.value = settings.llmResponseOpacity || '100';
            if (llmResponseOpacityValue) llmResponseOpacityValue.textContent = `${llmResponseOpacityInput.value}%`;
        }

        // Set C++ as default if no coding language is specified
        if (codingLanguageSelect) {
            codingLanguageSelect.value = settings.codingLanguage || 'cpp';
        }

        if (settings.activeSkill && activeSkillSelect) activeSkillSelect.value = settings.activeSkill;

        // Handle icon selection
        const selectedIcon = settings.selectedIcon || settings.appIcon;
        if (selectedIcon && iconGrid) {
            const iconOptions = iconGrid.querySelectorAll('.icon-option');
            iconOptions.forEach(option => {
                if (option.dataset.icon === selectedIcon) {
                    option.classList.add('selected');
                } else {
                    option.classList.remove('selected');
                }
            });
        }

        updateSpeechFieldStates();
    };

    // Load settings when window opens
    window.api.receive('load-settings', (settings) => {
        loadSettingsIntoUI(settings);
    });

    // Listen for settings window shown event
    if (window.electronAPI && window.electronAPI.receive) {
        window.electronAPI.receive('settings-window-shown', () => {
            requestCurrentSettings();
        });

    // Listen for coding language changes from other windows via helper
    window.electronAPI.onCodingLanguageChanged((event, data) => {
            if (data && data.language && codingLanguageSelect) {
                codingLanguageSelect.value = data.language;
                console.log('Language updated from overlay window:', data.language);
            }
    });
    }

    // Save settings helper function
    const saveSettings = () => {
        const settings = {};
        if (speechProviderSelect) settings.speechProvider = speechProviderSelect.value;
        if (azureKeyInput) settings.azureKey = azureKeyInput.value;
        if (azureRegionInput) settings.azureRegion = azureRegionInput.value;
        if (whisperCommandInput) settings.whisperCommand = whisperCommandInput.value;
        if (whisperModelInput) settings.whisperModel = whisperModelInput.value;
        if (whisperLanguageInput) settings.whisperLanguage = whisperLanguageInput.value;
        if (whisperDeviceSelect) settings.whisperDevice = whisperDeviceSelect.value;
        if (whisperCaptureModeSelect) settings.whisperCaptureMode = whisperCaptureModeSelect.value;
        if (whisperResponseTargetSelect) settings.whisperResponseTarget = whisperResponseTargetSelect.value;
        if (whisperSegmentMsInput) settings.whisperSegmentMs = whisperSegmentMsInput.value;
        if (whisperSilenceHangoverMsInput) settings.whisperSilenceHangoverMs = whisperSilenceHangoverMsInput.value;
        if (whisperMaxUtteranceMsInput) settings.whisperMaxUtteranceMs = whisperMaxUtteranceMsInput.value;
        if (geminiKeyInput) settings.geminiKey = geminiKeyInput.value;
        if (aiProviderSelect) settings.aiProvider = aiProviderSelect.value;
        if (openaiKeyInput) settings.openaiKey = openaiKeyInput.value;
        if (openaiModelInput) settings.openaiModel = openaiModelInput.value;
        if (openCodeModelSelect) settings.openCodeModel = openCodeModelSelect.value;
        if (ollamaModelInput) settings.ollamaModel = ollamaModelInput.value;
        if (ollamaBaseUrlInput) settings.ollamaBaseUrl = ollamaBaseUrlInput.value;
        if (autoAnswerEnabledInput) settings.autoAnswerEnabled = autoAnswerEnabledInput.checked;
        if (windowGapInput) settings.windowGap = windowGapInput.value;
        if (llmResponseOpacityInput) settings.llmResponseOpacity = llmResponseOpacityInput.value;
        if (codingLanguageSelect) settings.codingLanguage = codingLanguageSelect.value;
        if (activeSkillSelect) settings.activeSkill = activeSkillSelect.value;
        
        window.api.send('save-settings', settings);
    };

    const updateSpeechFieldStates = () => {
        const provider = speechProviderSelect ? speechProviderSelect.value : 'azure';

        // Show/hide provider-specific field groups instead of just disabling
        // them. This keeps the settings UI clean — only the relevant fields
        // for the selected provider are visible.
        const azureGroup = document.getElementById('azureFields');
        const whisperGroup = document.getElementById('whisperFields');
        const azureNote = document.getElementById('azureFieldsNote');

        if (azureGroup) {
            azureGroup.style.display = provider === 'azure' ? '' : 'none';
        }
        if (whisperGroup) {
            whisperGroup.style.display = provider === 'whisper' ? '' : 'none';
        }
        if (azureNote) {
            azureNote.style.display = provider === 'azure' ? '' : 'none';
        }

        // Also toggle disabled attribute for any leftover direct field refs
        [azureKeyInput, azureRegionInput].forEach(input => {
            if (input) input.disabled = provider !== 'azure';
        });
        [whisperCommandInput, whisperModelInput, whisperLanguageInput, whisperDeviceSelect,
            whisperCaptureModeSelect, whisperResponseTargetSelect, whisperSegmentMsInput,
            whisperSilenceHangoverMsInput, whisperMaxUtteranceMsInput].forEach(input => {
            if (input) input.disabled = provider !== 'whisper';
        });
    };

    // Add event listeners for all inputs
    const inputs = [
        azureKeyInput,
        azureRegionInput,
        whisperCommandInput,
        whisperModelInput,
        whisperLanguageInput,
        whisperDeviceSelect,
        whisperCaptureModeSelect,
        whisperResponseTargetSelect,
        whisperSegmentMsInput,
        whisperSilenceHangoverMsInput,
        whisperMaxUtteranceMsInput,
        geminiKeyInput,
        aiProviderSelect,
        openaiKeyInput,
        openaiModelInput,
        openCodeModelSelect,
        ollamaModelInput,
        ollamaBaseUrlInput,
        autoAnswerEnabledInput,
        windowGapInput,
        llmResponseOpacityInput
    ];

    inputs.forEach(input => {
        if (input) {
            input.addEventListener('change', saveSettings);
            input.addEventListener('blur', saveSettings);
        }
    });

    if (refreshOpenCodeModelsButton) {
        refreshOpenCodeModelsButton.addEventListener('click', () => refreshOpenCodeModels());
    }

    if (llmResponseOpacityInput && llmResponseOpacityValue) {
        llmResponseOpacityInput.addEventListener('input', () => {
            llmResponseOpacityValue.textContent = `${llmResponseOpacityInput.value}%`;
            if (window.electronAPI && window.electronAPI.previewLLMResponseOpacity) {
                window.electronAPI.previewLLMResponseOpacity(llmResponseOpacityInput.value)
                    .catch(error => console.error('Could not preview response opacity:', error));
            }
        });
    }

    if (speechProviderSelect) {
        speechProviderSelect.addEventListener('change', () => {
            updateSpeechFieldStates();
            saveSettings();
        });
    }

    // Language selection handler
    if (codingLanguageSelect) {
        codingLanguageSelect.addEventListener('change', (e) => {
            const lang = e.target.value;
            // use electronAPI so main broadcast is consistent
            if (window.electronAPI && window.electronAPI.saveSettings) {
                window.electronAPI.saveSettings({ codingLanguage: lang });
            } else {
                // fallback
                saveSettings();
            }
        });
    }

    // Skill selection handler
    if (activeSkillSelect) {
        activeSkillSelect.addEventListener('change', (e) => {
            saveSettings();
            // Also update the main window
            window.api.send('update-skill', e.target.value);
        });
    }

    updateSpeechFieldStates();

    // Initialize icon grid with correct paths
    const initializeIconGrid = () => {
        if (!iconGrid) return;

        const icons = [
            { key: 'terminal', name: 'Terminal', src: './assests/icons/terminal.png' },
            { key: 'activity', name: 'Activity', src: './assests/icons/activity.png' },
            { key: 'settings', name: 'Settings', src: './assests/icons/settings.png' }
        ];

        iconGrid.innerHTML = '';

        icons.forEach(icon => {
            const iconElement = document.createElement('div');
            iconElement.className = 'icon-option';
            iconElement.dataset.icon = icon.key;
            
            const img = document.createElement('img');
            img.src = icon.src;
            img.alt = icon.name;
            img.onload = () => {
                logger.info('Icon loaded successfully:', icon.src);
            };
            img.onerror = () => {
                console.error('Failed to load icon:', icon.src);
                // Try alternative paths
                const altPaths = [
                    `./assests/${icon.key}.png`,
                    `./assets/icons/${icon.key}.png`,
                    `./assets/${icon.key}.png`
                ];
                
                let pathIndex = 0;
                const tryNextPath = () => {
                    if (pathIndex < altPaths.length) {
                        img.src = altPaths[pathIndex];
                        pathIndex++;
                    } else {
                        img.style.display = 'none';
                        console.error('All icon paths failed for:', icon.key);
                    }
                };
                
                img.onload = () => {
                    logger.info('Icon loaded with alternative path:', img.src);
                };
                
                img.onerror = tryNextPath;
                tryNextPath();
            };
            
            const label = document.createElement('div');
            label.textContent = icon.name;
            
            iconElement.appendChild(img);
            iconElement.appendChild(label);
            
            // Click handler for icon selection
            iconElement.addEventListener('click', () => {                
                // Remove selection from all icons
                iconGrid.querySelectorAll('.icon-option').forEach(opt => {
                    opt.classList.remove('selected');
                });
                
                // Add selection to clicked icon
                iconElement.classList.add('selected');
                
                // Save the selection - this should trigger the app icon change
                window.api.send('save-settings', { selectedIcon: icon.key });
                
                // Show visual feedback
                iconElement.style.transform = 'scale(0.95)';
                setTimeout(() => {
                    iconElement.style.transform = 'scale(1)';
                }, 100);
            });
            
            iconGrid.appendChild(iconElement);
        });
    };

    // Initialize icon grid
    initializeIconGrid();

    // Request settings on load
    setTimeout(() => {
        requestCurrentSettings();
    }, 200);

    // ESC key to close
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            window.api.send('close-settings');
        }
    });
}); 
