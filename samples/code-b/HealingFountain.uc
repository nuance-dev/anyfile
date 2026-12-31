/** A fountain that heals whoever stands near it. */
class HealingFountain extends Actor
    placeable;

var() int   HealAmount;
var() float HealRadius;
var() ParticleSystemComponent Water;

simulated event PostBeginPlay()
{
    super.PostBeginPlay();
    if (Role == ROLE_Authority)
        SetTimer(1.0, true, 'HealNearby');
}

function HealNearby()
{
    local Pawn P;

    foreach OverlappingActors(class'Pawn', P, HealRadius)
    {
        if (P.Health > 0 && P.Health < P.HealthMax)
        {
            P.HealDamage(HealAmount, P.Controller, class'DamageType');
            `log("Healed" @ P.Name @ "to" @ P.Health);
        }
    }
}

defaultproperties
{
    HealAmount=5
    HealRadius=256.0

    Begin Object Class=ParticleSystemComponent Name=WaterComponent
        bAutoActivate=true
    End Object
    Water=WaterComponent
    Components.Add(WaterComponent)
}
