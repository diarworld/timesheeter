import { buildAssistantSystemPrompt } from 'lib/assistant-prompt';

describe('buildAssistantSystemPrompt', () => {
  it('includes today date and user info', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08', userName: 'Иван', userLogin: 'i.ivanov' });
    expect(prompt).toContain('2026-12-08');
    expect(prompt).toContain('Иван');
    expect(prompt).toContain('i.ivanov');
  });

  it('forbids non-Russian scripts in answers', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    expect(prompt).toContain('только русские буквы и латиница');
    expect(prompt).toContain('никогда не вставляй иероглифы');
  });

  it('guides the quick-hint scenarios', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    // queues come from the user's worklogs, not the static list
    expect(prompt).toContain('собери уникальные очереди из ключей задач');
    // analyze, not list
    expect(prompt).toContain('Просто список — плохой ответ');
    // worklog description quality
    expect(prompt).toContain('Оценивай качество описаний, а не объём');
  });

  it('assigns created issues to the creator and asks for queue/description', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    expect(prompt).toContain('Если очередь не названа — спроси');
    expect(prompt).toContain('предложи краткое описание');
    expect(prompt).toContain('передавай assignee = login из get_current_user прямо в create_issue');
    expect(prompt).toContain('не полагайся на дефолтного исполнителя очереди');
  });

  it('explains worklog duration format and confirmation-free mutations', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    expect(prompt).toContain('PT1H30M');
    expect(prompt).toContain('list_transitions');
    expect(prompt).toContain('get_current_user');
  });

  it('routes period worklog questions to search_worklogs instead of paging histories', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    expect(prompt).toContain('search_worklogs');
    expect(prompt).toContain('не вызывай list_issue_worklogs');
  });

  it('requires a real tool call for every mutation even after similar past actions', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08' });
    expect(prompt).toContain('только реальным вызовом инструмента');
    expect(prompt).toContain('Никогда не пиши «Готово»');
  });

  it('pins the current week bounds so the model does not compute them itself', () => {
    const prompt = buildAssistantSystemPrompt({
      today: '2026-12-09',
      weekday: 'среда',
      weekStart: '2026-12-07',
      weekEnd: '2026-12-13',
    });
    expect(prompt).toContain('Текущая неделя (пн–вс): 2026-12-07–2026-12-13, сегодня среда');
    expect(prompt).toContain('не пересчитывай его сам');
  });

  it('falls back to login only when display name is missing', () => {
    const prompt = buildAssistantSystemPrompt({ today: '2026-12-08', userLogin: 'i.ivanov' });
    expect(prompt).toContain('i.ivanov');
  });
});
