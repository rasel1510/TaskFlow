import { describe, expect, it } from 'vitest';
import { canUseModule, effectiveDepartment, insightSections, isCompanyManager } from '@/lib/suite/departments';

describe('department access to suite modules', () => {
  it('developers work in engineering, customers and insights — never sales or marketing', () => {
    expect(canUseModule('engineering', 'engineering', 'Member')).toBe(true);
    expect(canUseModule('customers', 'engineering', 'Member')).toBe(true);
    expect(canUseModule('sales', 'engineering', 'Member')).toBe(false);
    expect(canUseModule('marketing', 'engineering', 'Member')).toBe(false);
  });

  it('sales people never see engineering tools', () => {
    expect(canUseModule('sales', 'sales', 'Member')).toBe(true);
    expect(canUseModule('engineering', 'sales', 'Member')).toBe(false);
  });

  it('company Admins and Project Managers see every module', () => {
    for (const m of ['engineering', 'sales', 'marketing', 'customers', 'insights'] as const) {
      expect(canUseModule(m, 'marketing', 'Admin')).toBe(true);
      expect(canUseModule(m, 'customer', 'Project Manager')).toBe(true);
    }
    expect(isCompanyManager('Member')).toBe(false);
  });

  it('people without a department are treated as engineers', () => {
    expect(effectiveDepartment(null)).toBe('engineering');
    expect(effectiveDepartment('nonsense')).toBe('engineering');
    expect(effectiveDepartment('sales')).toBe('sales');
  });

  it('insights sections follow the department', () => {
    expect(insightSections('engineering', 'Member')).toMatchObject({ overview: false, engineering: true, sales: false });
    expect(insightSections('sales', 'Member')).toMatchObject({ sales: true, engineering: false, marketing: true });
    expect(insightSections('leadership', 'Member').overview).toBe(true);
  });
});
