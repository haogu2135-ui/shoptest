package com.example.shop.dto;

public class AdminDockerActionResponse {
    private boolean success;
    private String action;
    private String container;
    private String message;
    private String checkedAt;

    public boolean isSuccess() { return success; }
    public void setSuccess(boolean success) { this.success = success; }
    public String getAction() { return action; }
    public void setAction(String action) { this.action = action; }
    public String getContainer() { return container; }
    public void setContainer(String container) { this.container = container; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getCheckedAt() { return checkedAt; }
    public void setCheckedAt(String checkedAt) { this.checkedAt = checkedAt; }
}
