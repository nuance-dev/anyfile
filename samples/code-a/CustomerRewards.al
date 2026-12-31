table 50100 "Reward Level"
{
    Caption = 'Reward Level';
    DataClassification = CustomerContent;

    fields
    {
        field(1; Level; Text[20]) { Caption = 'Level'; }
        field(2; "Minimum Points"; Integer)
        {
            Caption = 'Minimum Points';
            MinValue = 0;

            trigger OnValidate()
            var
                RewardLevel: Record "Reward Level";
            begin
                RewardLevel.SetRange("Minimum Points", "Minimum Points");
                if not RewardLevel.IsEmpty() then
                    Error('Another level already starts at %1 points.', "Minimum Points");
            end;
        }
    }

    keys
    {
        key(PK; Level) { Clustered = true; }
    }
}
