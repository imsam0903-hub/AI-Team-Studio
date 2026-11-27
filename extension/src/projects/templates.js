export function createDefaultWorkflows(t) {
  return [
    {
      id: 'tpl-compare',
      name: t('tplCompareName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Responder A', provider: 'chatgpt', prompt: t('tplComparePrompt') },
        { id: 's2', role: 'Responder B', provider: 'gemini', prompt: t('tplComparePrompt') },
        { id: 's3', role: 'Synthesizer', provider: 'claude', prompt: t('tplSynthesizePrompt') }
      ]
    },
    {
      id: 'tpl-research',
      name: t('tplResearchName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Planner', provider: 'claude', prompt: t('tplResearchStep1') },
        { id: 's2', role: 'Verifier', provider: 'gemini', prompt: t('tplResearchStep2') },
        { id: 's3', role: 'Editor', provider: 'chatgpt', prompt: t('tplResearchStep3') }
      ]
    },
    {
      id: 'tpl-dev',
      name: t('tplDevName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Architect', provider: 'claude', prompt: t('tplDevStep1') },
        { id: 's2', role: 'Reviewer', provider: 'chatgpt', prompt: t('tplDevStep2') }
      ]
    },
    {
      id: 'tpl-content',
      name: t('tplContentName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Drafter', provider: 'claude', prompt: t('tplContentStep1') },
        { id: 's2', role: 'Proofreader', provider: 'chatgpt', prompt: t('tplContentStep2') }
      ]
    },
    {
      id: 'tpl-translate',
      name: t('tplTranslateName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Translator', provider: 'claude', prompt: t('tplTranslateStep1') },
        { id: 's2', role: 'Reviewer', provider: 'gemini', prompt: t('tplTranslateStep2') }
      ]
    },
    {
      id: 'tpl-custom',
      name: t('tplCustomName'),
      visibility: 'public',
      steps: [
        { id: 's1', role: 'Step 1', provider: 'claude', prompt: '' }
      ]
    }
  ];
}
