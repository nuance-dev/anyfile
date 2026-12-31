object MainForm: TMainForm
  Left = 192
  Top = 125
  Caption = 'Kitchen timer'
  ClientHeight = 161
  ClientWidth = 284
  Color = clBtnFace
  Font.Height = -11
  Font.Name = 'Tahoma'
  Position = poScreenCenter
  OnCreate = FormCreate
  object TimeLabel: TLabel
    Left = 24
    Top = 24
    Width = 236
    Height = 58
    Alignment = taCenter
    Caption = '03:00'
    Font.Height = -48
    ParentFont = False
  end
  object StartButton: TButton
    Left = 104
    Top = 112
    Width = 75
    Height = 25
    Caption = '&Start'
    Default = True
    TabOrder = 0
    OnClick = StartButtonClick
  end
  object Timer: TTimer
    Enabled = False
    OnTimer = TimerTick
    Left = 16
    Top = 112
  end
end
