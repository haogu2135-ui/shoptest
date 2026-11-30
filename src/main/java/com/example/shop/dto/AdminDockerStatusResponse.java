package com.example.shop.dto;

import java.util.List;

public class AdminDockerStatusResponse {
    private boolean available;
    private String message;
    private String checkedAt;
    private List<AdminDockerContainer> containers;

    public boolean isAvailable() { return available; }
    public void setAvailable(boolean available) { this.available = available; }
    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }
    public String getCheckedAt() { return checkedAt; }
    public void setCheckedAt(String checkedAt) { this.checkedAt = checkedAt; }
    public List<AdminDockerContainer> getContainers() { return containers; }
    public void setContainers(List<AdminDockerContainer> containers) { this.containers = containers; }
}
