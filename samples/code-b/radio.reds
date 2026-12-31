// Plays a quiet notification sound when the player sits in a car at night
module Example.NightRadio

@addField(PlayerPuppet)
let m_nightDrives: Int32;

@wrapMethod(PlayerPuppet)
protected cb func OnMountingEvent(evt: ref<MountingEvent>) -> Bool {
    let game: GameInstance = this.GetGame();
    let hour: Int32 = GameTime.Hours(GameInstance.GetTimeSystem(game).GetGameTime());

    if hour >= 22 || hour < 5 {
        this.m_nightDrives += 1;
        GameObject.PlaySoundEvent(this, n"ui_menu_hover");
        LogChannel(n"DEBUG", s"Night drive number \(this.m_nightDrives)");
    }
    return wrappedMethod(evt);
}
