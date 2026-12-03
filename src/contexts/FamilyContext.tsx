import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useAuth } from './AuthContext';
import {
  familyService,
  type Family,
  type FamilyMember,
  type FamilyInvitation,
  type Category,
} from '@/services/family.service';
import type { FamilyRole } from '@/types/database.types';

interface FamilyContextType {
  activeFamily: Family | null;
  activeRole: FamilyRole | null;
  myFamilies: Array<{ family_id: string; role: FamilyRole; families: Family | null }>;
  members: FamilyMember[];
  categories: Category[];
  pendingInvitations: FamilyInvitation[];
  needsOnboardingChoice: boolean;
  loading: boolean;
  refreshFamilies: () => Promise<void>;
  switchFamily: (familyId: string) => Promise<void>;
  forceCreateFirstFamily: () => Promise<void>;
}

const FamilyContext = createContext<FamilyContextType | undefined>(undefined);

export const FamilyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, settings, refreshProfile } = useAuth();
  const [activeFamily, setActiveFamily] = useState<Family | null>(null);
  const [activeRole, setActiveRole] = useState<FamilyRole | null>(null);
  const [myFamilies, setMyFamilies] = useState<Array<{ family_id: string; role: FamilyRole; families: Family | null }>>([]);
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pendingInvitations, setPendingInvitations] = useState<FamilyInvitation[]>([]);
  const [needsOnboardingChoice, setNeedsOnboardingChoice] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const loadFamilyData = useCallback(async () => {
    if (!user) {
      setActiveFamily(null);
      setActiveRole(null);
      setMyFamilies([]);
      setMembers([]);
      setCategories([]);
      setPendingInvitations([]);
      setNeedsOnboardingChoice(false);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);

      // 1. Cek undangan pending untuk email user ini
      if (user.email) {
        const myPending = await familyService.getMyPendingInvitations(user.email);
        setPendingInvitations(myPending);
      }

      // 2. Ambil daftar keluarga milik user
      let familiesData = (await familyService.getMyFamilies()) as unknown as Array<{
        family_id: string;
        role: FamilyRole;
        families: Family | null;
      }>;

      let currentActiveId = settings?.active_family_id ?? null;

      // 3. Jika belum punya keluarga atau active_family_id kosong, jalankan bootstrap
      if (familiesData.length === 0 || !currentActiveId) {
        const bootstrapRes = await familyService.bootstrapUserFamily(false);
        if (bootstrapRes.status === 'PENDING_INVITATIONS_EXIST') {
          setNeedsOnboardingChoice(true);
          setMyFamilies([]);
          setActiveFamily(null);
          setActiveRole(null);
          setMembers([]);
          setCategories([]);
          return;
        }

        setNeedsOnboardingChoice(false);
        if (bootstrapRes.family_id) {
          currentActiveId = bootstrapRes.family_id;
          familiesData = (await familyService.getMyFamilies()) as unknown as Array<{
            family_id: string;
            role: FamilyRole;
            families: Family | null;
          }>;
          await refreshProfile();
        }
      } else {
        setNeedsOnboardingChoice(false);
      }

      setMyFamilies(familiesData);

      const targetEntry =
        familiesData.find((f) => f.family_id === currentActiveId) ?? familiesData[0] ?? null;

      if (targetEntry && targetEntry.families) {
        setActiveFamily(targetEntry.families);
        setActiveRole(targetEntry.role);

        const [membersData, categoriesData] = await Promise.all([
          familyService.getFamilyMembers(targetEntry.family_id),
          familyService.getCategories(targetEntry.family_id),
        ]);

        setMembers(membersData as unknown as FamilyMember[]);
        setCategories(categoriesData);
      } else {
        setActiveFamily(null);
        setActiveRole(null);
        setMembers([]);
        setCategories([]);
      }
    } catch (err) {
      console.error('Failed to load family data:', err);
    } finally {
      setLoading(false);
    }
  }, [user, settings?.active_family_id, refreshProfile]);

  useEffect(() => {
    loadFamilyData();
  }, [loadFamilyData]);

  const switchFamily = async (familyId: string) => {
    await familyService.switchActiveFamily(familyId);
    await refreshProfile();
    await loadFamilyData();
  };

  const forceCreateFirstFamily = async () => {
    await familyService.bootstrapUserFamily(true);
    setNeedsOnboardingChoice(false);
    await refreshProfile();
    await loadFamilyData();
  };

  return (
    <FamilyContext.Provider
      value={{
        activeFamily,
        activeRole,
        myFamilies,
        members,
        categories,
        pendingInvitations,
        needsOnboardingChoice,
        loading,
        refreshFamilies: loadFamilyData,
        switchFamily,
        forceCreateFirstFamily,
      }}
    >
      {children}
    </FamilyContext.Provider>
  );
};

export const useFamily = () => {
  const context = useContext(FamilyContext);
  if (!context) throw new Error('useFamily must be used within a FamilyProvider');
  return context;
};
