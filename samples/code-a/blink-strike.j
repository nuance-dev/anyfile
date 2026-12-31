globals
    constant integer BLINK_ID = 'A000'
    constant real    DAMAGE   = 75.0
    group            udg_Targets = null
endglobals

function BlinkStrike_Conditions takes nothing returns boolean
    return GetSpellAbilityId() == BLINK_ID
endfunction

function BlinkStrike_Actions takes nothing returns nothing
    local unit caster = GetTriggerUnit()
    local unit target = GetSpellTargetUnit()
    local real angle  = GetUnitFacing(target) * bj_DEGTORAD

    // Appear behind the enemy
    call SetUnitX(caster, GetUnitX(target) - 100.0 * Cos(angle))
    call SetUnitY(caster, GetUnitY(target) - 100.0 * Sin(angle))
    call UnitDamageTarget(caster, target, DAMAGE, true, false, ATTACK_TYPE_HERO, DAMAGE_TYPE_NORMAL, null)
    call DestroyEffect(AddSpecialEffectTarget("Abilities\\Spells\\NightElf\\Blink\\BlinkTarget.mdl", caster, "origin"))

    set caster = null
    set target = null
endfunction

function InitTrig_BlinkStrike takes nothing returns nothing
    local trigger t = CreateTrigger()
    call TriggerRegisterAnyUnitEventBJ(t, EVENT_PLAYER_UNIT_SPELL_EFFECT)
    call TriggerAddCondition(t, Condition(function BlinkStrike_Conditions))
    call TriggerAddAction(t, function BlinkStrike_Actions)
endfunction
