// Opens the chest only for a character who carries the silver key
#include "nw_i0_tool"

const string KEY_TAG = "SilverKey";

void main()
{
    object oPC = GetLastUsedBy();
    if (!GetIsPC(oPC)) return;

    if (GetIsObjectValid(GetItemPossessedBy(oPC, KEY_TAG)))
    {
        SetLocked(OBJECT_SELF, FALSE);
        ApplyEffectToObject(DURATION_TYPE_INSTANT, EffectVisualEffect(VFX_IMP_KNOCK), OBJECT_SELF);
        GiveXPToCreature(oPC, 50);
        FloatingTextStringOnCreature("The lock turns with a soft click.", oPC);
    }
    else
    {
        SendMessageToPC(oPC, "The chest is locked.");
    }
}
