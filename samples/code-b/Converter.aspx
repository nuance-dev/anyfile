<%@ Page Language="C#" AutoEventWireup="true" %>

<script runat="server">
    protected void Convert_Click(object sender, EventArgs e)
    {
        if (!Page.IsValid) return;
        double miles = double.Parse(Miles.Text);
        Result.Text = string.Format("{0:N1} km", miles * 1.609344);
        History.Items.Insert(0, new ListItem(miles + " mi = " + Result.Text));
    }
</script>

<!DOCTYPE html>
<html>
<head runat="server"><title>Miles to kilometres</title></head>
<body>
    <form id="form1" runat="server">
        <asp:Label runat="server" AssociatedControlID="Miles" Text="Miles" />
        <asp:TextBox ID="Miles" runat="server" TextMode="Number" />
        <asp:RequiredFieldValidator runat="server" ControlToValidate="Miles" ErrorMessage="How many?" />
        <asp:Button runat="server" Text="Convert" OnClick="Convert_Click" />
        <h2><asp:Literal ID="Result" runat="server" /></h2>
        <asp:ListBox ID="History" runat="server" Rows="6" />
    </form>
</body>
</html>
